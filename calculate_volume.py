#!/usr/bin/env python3
"""
NANSEN DVN VOLUME CALCULATOR - KNOWN OAPS ONLY

Only calculate volume for KNOWN OApps where we can verify:
1. The asset type (OFT/stablecoin/gold)
2. The price
3. The payload structure

For UNKNOWN OApps, count transactions but set volume = 0.
"""

import sqlite3
import json
from collections import defaultdict

DB_PATH = "../data/dvn_intelligence.db"

NANSEN_DVN_ADDRESSES = [
    "0x00a979a5d306e9c5f8cf473659e75f8002e06fc8",
    "0x01f9aad7c53626bf8807d640d9ddf852254d6f63",
    "0x0a8618f71db88ab5d0caf0610ede19f0ab8817c5",
    "0x13feb7234ff60a97af04477d6421415766753ba3",
    "0x144c6a7a17781e165f430b18f0680c5b3e3713e2",
    "0x3a4636e9ab975d28d3af808b4e1c9fd936374e30",
    "0x3b0531eb02ab4ad72e7a531180beef9493a00dd2",
    "0x534c6b3e6805e9287ff1d49c349d5f7a01b9b7f5",
    "0x57555da46d20f39bc6795bcd6ff50ce425a0e5af",
    "0x58620c352dd33eaaa2f6513877515453e20e8656",
    "0x64d684840881b45869b0c72b17aa911a3fc4305e",
    "0x93ac538152e1bc4f093ae5666ee9fd1d84f4f4bf",
    "0xaca0e85588ae161b15e953eeab105c1b73c60f54",
    "0xc2a0c36f5939a14966705c7cec813163faeea1f0",
    "0xc816afa2f1c4ab615fe735270d1831fa7d067d15",
    "0xcfe987ebff7612b53d145dd70ee24d00e12d6a1f",
    "0xf007f1fef50c0acaf4418741454bcaeaecb96b87",
    "0xf85f51c1d5b4de2446d99b104acfca7ff63bd3ad",
]

# KNOWN OApps with verified prices
OAPP_MAP = {
    "0x6c96de32cea08842dcc4058c14d3aaad7fa41dee": ("USDT0", 1.0),
    "0x1f748c76de468e9d11bd340fa9d5cbadf315dfb0": ("UsdtOFT", 1.0),
    "0x032d86656db142138ac97d2c5c4e3766e8c0482d": ("ALLO", 0.35),
    "0x6ef2ffb38d64afe18ce782da280b300e358cfeaf": ("ACU", 0.15),
    "0xb9c2321bb7d0db468f570d10a424d1cc8efd696c": ("XAUt0", 2900.0),
    "0xc5fed7c8ccc75d8a72b601a66dffd7a489073f0b": ("ACU", 0.15),
    "0x7130e2563974219f3dd152575c7468d7c2ad0d96": ("REKT", 0.001),
    "0xa15d5c95b7c0eecac06f673ad390ad6066705af7": ("NAV", 1.0),
}

# Custom OApps that are NOT token transfers (confirmed via LayerZero Scan)
# These should be skipped from volume calculation
CUSTOM_OAPPS = [
    "0x4ad11f4d6b4626e426fbe88e8f1c78f469ca33be",  # Acurast (Ethereum) - cross-chain DePIN messages
    "0x92db5a14a520eee59499261e83c27fa135f43bc8",  # HeyElsa (Base) - cross-chain app messages
    "0x21d7841a14f97577463663d8ac54fd725b531f0c",  # Unknown - no token transfer
    "0x4c7e7371e40b3f8c74dda97e967a47eee6b0b38f",  # Unknown - no token transfer
]

def classify_payload(payload_hex):
    if not payload_hex:
        return "NO_PAYLOAD"
    
    if payload_hex.startswith('0x'):
        payload_hex = payload_hex[2:]
    
    byte_length = len(payload_hex) // 2
    
    if payload_hex[:4] in ['0001', '0002', '0003']:
        return "COMPOSE"
    
    if byte_length == 40:
        return "STANDARD_OFT"
    elif byte_length == 64:
        return "LEGACY_OFT_V1"
    elif byte_length < 40:
        return "SHORT"
    else:
        return "EXTENDED"

def decode_standard_oft(payload_hex):
    if payload_hex.startswith('0x'):
        payload_hex = payload_hex[2:]
    try:
        amount_hex = payload_hex[64:80]
        amount_raw = int(amount_hex, 16)
        return amount_raw / 1_000_000
    except:
        return None

def decode_compose_oft(payload_hex):
    if payload_hex.startswith('0x'):
        payload_hex = payload_hex[2:]
    try:
        amount_hex = payload_hex[68:84]
        amount_raw = int(amount_hex, 16)
        return amount_raw / 1_000_000
    except:
        return None

def decode_legacy_oft_v1(payload_hex):
    if payload_hex.startswith('0x'):
        payload_hex = payload_hex[2:]
    try:
        amount_hex = payload_hex[64:128]
        amount_raw = int(amount_hex, 16)
        return amount_raw / (10 ** 18)
    except:
        return None

def main():
    print("=" * 70)
    print("NANSEN DVN VOLUME CALCULATOR - KNOWN OAPS ONLY")
    print("Only calculating volume for verified OApps")
    print("=" * 70)
    
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    cursor = conn.cursor()
    
    addr_list = ",".join([f"'{addr.lower()}'" for addr in NANSEN_DVN_ADDRESSES])
    
    print("\n[1/3] Getting Nansen transactions...")
    cursor.execute(f"SELECT DISTINCT tx_hash FROM dvn_attribution WHERE LOWER(dvn_address) IN ({addr_list})")
    nansen_hashes = set(row['tx_hash'] for row in cursor.fetchall())
    print(f"      Total: {len(nansen_hashes):,}")
    
    print("\n[2/3] Processing payloads...")
    
    type_counts = defaultdict(int)
    volume_by_symbol = defaultdict(lambda: {"txs": 0, "decoded": 0, "tokens": 0.0, "usd": 0.0})
    
    batch_size = 5000
    hash_list = list(nansen_hashes)
    
    for i in range(0, len(hash_list), batch_size):
        batch = hash_list[i:i+batch_size]
        placeholders = ",".join(["?" for _ in batch])
        
        cursor.execute(f"""
            SELECT tx_hash, oapp_address, payload
            FROM transactions
            WHERE tx_hash IN ({placeholders})
        """, batch)
        
        for row in cursor:
            oapp = (row['oapp_address'] or '').lower()
            payload = row['payload']
            
            payload_type = classify_payload(payload)
            type_counts[payload_type] += 1
            
            # Check if this is a KNOWN OApp
            if oapp in OAPP_MAP:
                symbol, price = OAPP_MAP[oapp]
                is_known = True
            else:
                symbol = "UNKNOWN"
                price = 0  # Don't calculate volume for unknown OApps
                is_known = False
            
            volume_by_symbol[symbol]["txs"] += 1
            
            # Only decode for KNOWN OApps
            if not is_known:
                continue
            
            tokens = None
            if payload_type == "STANDARD_OFT":
                tokens = decode_standard_oft(payload)
            elif payload_type == "COMPOSE":
                tokens = decode_compose_oft(payload)
            elif payload_type == "LEGACY_OFT_V1":
                tokens = decode_legacy_oft_v1(payload)
            
            if tokens is not None:
                usd = tokens * price
                volume_by_symbol[symbol]["decoded"] += 1
                volume_by_symbol[symbol]["tokens"] += tokens
                volume_by_symbol[symbol]["usd"] += usd
    
    conn.close()
    
    # RESULTS
    total_txs = sum(type_counts.values())
    known_txs = sum(d['txs'] for sym, d in volume_by_symbol.items() if sym != "UNKNOWN")
    unknown_txs = volume_by_symbol.get("UNKNOWN", {}).get("txs", 0)
    total_decoded = sum(d['decoded'] for _, d in volume_by_symbol.items())
    
    print("\n" + "=" * 70)
    print("PAYLOAD TYPE DISTRIBUTION")
    print("=" * 70)
    print(f"\n{'Type':<15} {'Count':>10} {'%':>8}")
    print("-" * 40)
    for ptype in ["STANDARD_OFT", "COMPOSE", "LEGACY_OFT_V1", "EXTENDED", "SHORT", "NO_PAYLOAD"]:
        if ptype in type_counts:
            count = type_counts[ptype]
            pct = count / total_txs * 100
            print(f"{ptype:<15} {count:>10,} {pct:>7.1f}%")
    
    print("\n" + "=" * 70)
    print("VOLUME BY SYMBOL (Known OApps Only)")
    print("=" * 70)
    
    sorted_symbols = sorted(
        [(s, d) for s, d in volume_by_symbol.items() if s != "UNKNOWN"],
        key=lambda x: -x[1]['usd']
    )
    total_usd = sum(d['usd'] for _, d in sorted_symbols)
    
    print(f"\n{'Symbol':<15} {'Txs':>10} {'Decoded':>10} {'Tokens':>15} {'USD Volume':>18}")
    print("-" * 75)
    for symbol, data in sorted_symbols:
        tokens = data['tokens']
        usd = data['usd']
        
        if tokens >= 1_000_000_000:
            tok_str = f"{tokens/1_000_000_000:.2f}B"
        elif tokens >= 1_000_000:
            tok_str = f"{tokens/1_000_000:.2f}M"
        elif tokens >= 1_000:
            tok_str = f"{tokens/1_000:.2f}K"
        else:
            tok_str = f"{tokens:.2f}"
        
        if usd >= 1_000_000_000:
            usd_str = f"${usd/1_000_000_000:.2f}B"
        elif usd >= 1_000_000:
            usd_str = f"${usd/1_000_000:.2f}M"
        elif usd >= 1_000:
            usd_str = f"${usd/1_000:.2f}K"
        else:
            usd_str = f"${usd:.2f}"
        
        print(f"{symbol:<15} {data['txs']:>10,} {data['decoded']:>10,} {tok_str:>15} {usd_str:>18}")
    
    print("-" * 75)
    if total_usd >= 1_000_000_000:
        total_str = f"${total_usd/1_000_000_000:.2f}B"
    elif total_usd >= 1_000_000:
        total_str = f"${total_usd/1_000_000:.2f}M"
    else:
        total_str = f"${total_usd:,.2f}"
    print(f"{'SUBTOTAL':<15} {known_txs:>10,} {total_decoded:>10,} {'':>15} {total_str:>18}")
    print(f"{'UNKNOWN':<15} {unknown_txs:>10,} {'N/A':>10} {'N/A':>15} {'N/A':>18}")
    
    print("\n" + "=" * 70)
    print("SUMMARY")
    print("=" * 70)
    print(f"\nTotal Transactions: {total_txs:,}")
    print(f"  Known OApps: {known_txs:,} ({known_txs/total_txs*100:.1f}%)")
    print(f"  Unknown OApps: {unknown_txs:,} ({unknown_txs/total_txs*100:.1f}%)")
    print(f"\nDecoded: {total_decoded:,}")
    print(f"\nTOTAL VOLUME SECURED (Known OApps): {total_str}")
    print("=" * 70)
    
    output = {
        "methodology": "KNOWN_OAPS_ONLY",
        "total_transactions": total_txs,
        "known_oapp_txs": known_txs,
        "unknown_oapp_txs": unknown_txs,
        "decoded": total_decoded,
        "total_volume_usd": total_usd,
        "by_type": dict(type_counts),
        "by_symbol": {k: dict(v) for k, v in sorted_symbols}
    }
    
    with open("volume_results.json", "w") as f:
        json.dump(output, f, indent=2)
    
    print(f"\nSaved to volume_results.json")

if __name__ == "__main__":
    main()
