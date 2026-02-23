# Nansen DVN Analysis — Complete Methodology

> **Purpose:** A step-by-step guide for replicating this analysis. Covers data extraction, address verification, payload decoding, and volume calculation.

---

## Table of Contents

1. [Objective](#1-objective)
2. [Data Sources](#2-data-sources)
3. [Step 1: DVN Address Verification](#3-step-1-dvn-address-verification)
4. [Step 2: Transaction Extraction](#4-step-2-transaction-extraction)
5. [Step 3: Payload Classification](#5-step-3-payload-classification)
6. [Step 4: Payload Decoding](#6-step-4-payload-decoding)
7. [Step 5: OApp Identification](#7-step-5-oapp-identification)
8. [Step 6: Volume Calculation](#8-step-6-volume-calculation)
9. [Scripts Reference](#9-scripts-reference)
10. [Troubleshooting](#10-troubleshooting)

---

## 1. Objective

Calculate the USD volume secured by Nansen DVN across all chains over a 90-day period.

**Key Questions:**
- How many transactions did Nansen DVN verify?
- What is the total USD value of those transactions?
- Which assets/protocols are Nansen securing?
- Which chains show emerging activity?

---

## 2. Data Sources

| Source | Purpose | Location |
|--------|---------|----------|
| `dvn_intelligence.db` | Transaction data | `data/dvn_intelligence.db` |
| `dvns.txt` | DVN registry | `dvns.txt` (root) |
| LayerZero Scan API | Transaction collection | Historical polling |

**Database Schema:**
```sql
-- Key tables
transactions (tx_hash, oapp_address, payload, ...)
dvn_attribution (tx_hash, dvn_address)
```

---

## 3. Step 1: DVN Address Verification

### Problem
The DVN registry (`dvns.txt`) contains ALL DVN addresses across 21 providers. We need to extract ONLY Nansen addresses.

### Solution
Parse `dvns.txt` for entries where `canonicalName = "Nansen"`.

### Command
```bash
# Extract Nansen EVM addresses from dvns.txt
grep -A 10 '"canonicalName": "Nansen"' dvns.txt | grep '"address"' | grep -o '0x[a-fA-F0-9]*'
```

### Result
**18 EVM addresses** (Ethereum, Base, Arbitrum, etc.)

```
0x3a4636e9ab975d28d3af808b4e1c9fd936374e30  # ethereum
0x93ac538152e1bc4f093ae5666ee9fd1d84f4f4bf  # base
0x01f9aad7c53626bf8807d640d9ddf852254d6f63  # arbitrum
... (18 total)
```

### ⚠️ Critical Lesson
Earlier analysis used WRONG addresses (BWare Labs, Nethermind) resulting in 466k transactions instead of 74k. **Always verify canonicalName.**

---

## 4. Step 2: Transaction Extraction

### Query
```sql
SELECT DISTINCT tx_hash 
FROM dvn_attribution 
WHERE LOWER(dvn_address) IN (
    '0x3a4636e9ab975d28d3af808b4e1c9fd936374e30',
    '0x93ac538152e1bc4f093ae5666ee9fd1d84f4f4bf',
    -- ... all 18 addresses
);
```

### Result
**74,380 unique transactions**

---

## 5. Step 3: Payload Classification

### Problem
Different LayerZero message types have different payload structures. We cannot use one decoder for all.

### Classification Logic
```python
def classify_payload(payload_hex):
    byte_length = len(payload_hex) // 2
    
    # Check for version prefix (compose messages)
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
```

### Distribution (74,380 txs)
| Type | Count | % | Decodable? |
|------|-------|---|------------|
| STANDARD_OFT | 60,259 | 81% | ✅ Yes |
| COMPOSE | 10,617 | 14% | ✅ Yes |
| EXTENDED | 3,497 | 5% | ❌ Skip |
| LEGACY_OFT_V1 | 5 | 0% | ✅ Yes |

---

## 6. Step 4: Payload Decoding

### LayerZero OFT Payload Structures

**STANDARD_OFT (40 bytes):**
```
[sendTo: 32 bytes][amountSD: 8 bytes]
```
- Amount at bytes 32-39 (hex chars 64-79)
- Shared decimals = 6

**COMPOSE OFT (42+ bytes, version prefix):**
```
[version: 2 bytes][sendTo: 32 bytes][amountSD: 8 bytes][compose data...]
```
- Amount at bytes 34-41 (hex chars 68-83)
- Shared decimals = 6

**LEGACY_OFT_V1 (64 bytes):**
```
[sendTo: 32 bytes][amount: 32 bytes]
```
- Amount at bytes 32-63 (hex chars 64-127)
- Local decimals = 18

### Decoder Functions
```python
def decode_standard_oft(payload_hex):
    amount_hex = payload_hex[64:80]  # bytes 32-39
    amount_raw = int(amount_hex, 16)
    return amount_raw / 1_000_000    # 6 decimals

def decode_compose_oft(payload_hex):
    amount_hex = payload_hex[68:84]  # bytes 34-41 (after 2-byte prefix)
    amount_raw = int(amount_hex, 16)
    return amount_raw / 1_000_000    # 6 decimals

def decode_legacy_oft_v1(payload_hex):
    amount_hex = payload_hex[64:128] # bytes 32-63
    amount_raw = int(amount_hex, 16)
    return amount_raw / (10 ** 18)   # 18 decimals
```

### Source
Confirmed by LayerZero docs: [OFTMsgCodec.sol](https://github.com/LayerZero-Labs/devtools/blob/main/packages/oft-evm/contracts/libs/OFTMsgCodec.sol)

---

## 7. Step 5: OApp Identification

### Problem
We have transaction data with `oapp_address` but no symbol/price.

### Solution
Query block explorers (Etherscan, BaseScan) to identify each OApp.

### Verified OApps
| Address | Symbol | Price | Chain |
|---------|--------|-------|-------|
| `0x6c96de32cea08842dcc4058c14d3aaad7fa41dee` | USDT0 | $1.00 | Ethereum |
| `0x1f748c76de468e9d11bd340fa9d5cbadf315dfb0` | UsdtOFT | $1.00 | Ethereum |
| `0xb9c2321bb7d0db468f570d10a424d1cc8efd696c` | XAUt0 | $2,900 | Ethereum |
| `0x032d86656db142138ac97d2c5c4e3766e8c0482d` | ALLO | $0.35 | Base |
| `0x6ef2ffb38d64afe18ce782da280b300e358cfeaf` | ACU | $0.15 | BSC |
| `0x7130e2563974219f3dd152575c7468d7c2ad0d96` | REKT | $0.001 | Ethereum |
| `0xa15d5c95b7c0eecac06f673ad390ad6066705af7` | NAV | $1.00 | Bera |

### Script
```bash
node resolve_oapp_identities.js
# Outputs: oapp_identities.json
```

---

## 8. Step 6: Volume Calculation

### Formula
```
volume_usd = (amount_raw / 10^decimals) × price_usd
```

### Final Results

| Symbol | Transactions | Decoded | Volume (USD) |
|--------|--------------|---------|--------------|
| USDT0 | 41,908 | 39,844 | $16.94B |
| UsdtOFT | 10,442 | 10,436 | $917.50M |
| NAV | 905 | 905 | $216.09M |
| REKT | 2,213 | 2,213 | $77.09M |
| XAUt0 | 2,656 | 2,425 | $70.20M |
| ALLO | 3,581 | 3,581 | $1.43M |
| ACU | 5,310 | 5,310 | $1.20M |
| **SUBTOTAL** | **67,015** | **64,714** | **$18.23B** |
| UNKNOWN | 7,365 | N/A | N/A |

### Coverage
- **Known OApps:** 67,015 (90.1%)
- **Unknown OApps:** 7,365 (9.9%)
- **Total Decoded:** 64,714
- **Total Volume:** $18.23B

---

## 9. Scripts Reference

| Script | Purpose | Command |
|--------|---------|---------|
| `calculate_volume.py` | Main volume calculator | `python3 calculate_volume.py` |
| `fresh_analysis.js` | Transaction analysis | `node fresh_analysis.js` |
| `resolve_oapp_identities.js` | OApp lookup | `node resolve_oapp_identities.js` |
| `analyze_stacks.js` | DVN stack analysis | `node analyze_stacks.js` |

### Database Queries
```sql
-- Count Nansen transactions
SELECT COUNT(DISTINCT tx_hash) FROM dvn_attribution 
WHERE LOWER(dvn_address) IN (...nansen_addresses...);

-- Get payload samples
SELECT payload, oapp_address FROM transactions 
WHERE tx_hash IN (SELECT tx_hash FROM dvn_attribution WHERE ...);
```

---

## 10. Troubleshooting

### Issue: Wrong transaction count (466k vs 74k)
**Cause:** Used addresses from wrong DVN (BWare, Nethermind)
**Fix:** Verify `canonicalName = "Nansen"` in dvns.txt

### Issue: Garbage volume numbers (trillions)
**Cause:** Wrong byte offset for payload decoding
**Fix:** Use classification approach — different structures need different decoders

### Issue: UsdtOFT showing $0 volume
**Cause:** UsdtOFT uses COMPOSE format (version prefix), not STANDARD_OFT
**Fix:** Decode COMPOSE payloads with offset +2 bytes (amount at bytes 34-41)

### Issue: Unknown OApps
**Cause:** OApp not in our verified list
**Fix:** Look up on block explorer OR ask LayerZero AI with tx hash

---

## Sample Transaction Hashes for Unknown OApps

For LayerZero AI identification:
```
OApp: 0x4ad11f4d6b4626e426fbe88e8f1c78f469ca33be (880 txs)
TX:   0x6a0e36a26a940af3f589ba6f5e06a42e9ee28565b5cb0706676fda96dd63d349

OApp: 0x92db5a14a520eee59499261e83c27fa135f43bc8 (250 txs)
TX:   0x990614822b837c49d0cebf71fc9df708fb7ed845b22ba15b9fc06ad7cb0d0bee

OApp: 0x21d7841a14f97577463663d8ac54fd725b531f0c (97 txs)
TX:   0xa997f4804eee50116119c09a855ed6db078a768fe25a702ae494bf3785000246
```

---

## Output Files

| File | Description |
|------|-------------|
| `volume_results.json` | Final volume data |
| `verified_analysis.json` | OApp and chain breakdown |
| `Nansen_Pitch_Deck.md` | DM template |
| `images/nansen_dvn_one_pager.svg` | Visual summary |

---

*Last updated: 2026-02-06 | @itz_tentebo*
