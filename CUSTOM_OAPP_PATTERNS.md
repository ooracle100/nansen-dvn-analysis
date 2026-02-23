# Custom OApp Patterns — Reference Guide

> **Purpose:** Document non-OFT message patterns discovered during Nansen DVN analysis for future reference.

---

## Key Finding

**Not all LayerZero messages contain token transfers.** When analyzing DVN volume, we must filter out custom OApp messages that don't have decodable transfer amounts.

---

## Custom OApp Examples (No Token Transfer)

### 1. Acurast (DePIN Protocol)

| Field | Value |
|-------|-------|
| OApp Address | `0x4ad11f4d6b4626e426fbe88e8f1c78f469ca33be` |
| Transactions | 880 |
| Sample TX | `0x6a0e36a26a940af3f589ba6f5e06a42e9ee28565b5cb0706676fda96dd63d349` |
| Destination | BSC (`0x6EF2FFB38D64aFE18ce782DA280b300e358CFeAF`) |
| DVN Stack | Horizen + Nansen + Canary |
| Message Type | **Custom OApp** (not OFT/ONFT) |
| Tokens Transferred | **None** |

**Payload Sample:**
```
0x0000000000000000000000006c8ffe4a0f88a8732017801f91bac1dc52f53837000000000016e360
```

**Analysis:** This is a cross-chain instruction or data message for the Acurast DePIN protocol. The payload is application-specific and requires the Acurast contract ABI to decode. It does NOT contain transfer amount data.

---

### 2. HeyElsa (Cross-Chain App)

| Field | Value |
|-------|-------|
| OApp Address | `0x92db5a14a520eee59499261e83c27fa135f43bc8` |
| Transactions | 250 |
| Sample TX | `0x990614822b837c49d0cebf71fc9df708fb7ed845b22ba15b9fc06ad7cb0d0bee` |
| Destination | Mantle (`0x29cc30f9d113b356ce408667aa6433589cecbdca`) |
| DVN Stack | Deutsche Telekom + Nansen + Canary |
| Message Type | **Custom OApp** (not OFT/ONFT) |
| Tokens Transferred | **None** |

**Payload Sample:**
```
0x000000000000000000000000f5f3ef3787a1c068c8cafef35f07fa784977bea100000000c9db5152
```

**Analysis:** Cross-chain instruction for HeyElsa protocol. Not a token transfer.

---

## How to Identify Custom OApps

### 1. Check LayerZero Registry
```
OApp not in official LayerZero OFT/ONFT deployments → likely custom
```

### 2. Analyze Payload Structure
```
Standard OFT:  [recipient: 32 bytes][amount: 8 bytes] = 40 bytes
Custom OApp:   Variable, doesn't match OFT structure
```

### 3. Check LayerZero Scan
```
If "Tokens Transferred: None" → custom OApp, skip for volume
```

---

## Volume Calculation Rule

**Rule:** Only decode payloads that match known OFT structures:

```python
def should_decode_for_volume(oapp_address, payload):
    # Skip known custom OApps
    CUSTOM_OAPPS = [
        '0x4ad11f4d6b4626e426fbe88e8f1c78f469ca33be',  # Acurast
        '0x92db5a14a520eee59499261e83c27fa135f43bc8',  # HeyElsa
        '0x21d7841a14f97577463663d8ac54fd725b531f0c',  # Unknown
        '0x4c7e7371e40b3f8c74dda97e967a47eee6b0b38f',  # Unknown
    ]
    
    if oapp_address.lower() in CUSTOM_OAPPS:
        return False
    
    # Only decode known OFT structures
    return classify_payload(payload) in ['STANDARD_OFT', 'COMPOSE', 'LEGACY_OFT_V1']
```

---

## Impact on Analysis

| Category | Count | % | Volume |
|----------|-------|---|--------|
| OFT Transfers (Known) | 67,015 | 90.1% | $18.23B |
| Custom OApps (Skipped) | 7,365 | 9.9% | N/A |

**Result:** Our conservative approach was correct. The skipped transactions are custom OApp messages without token transfers.

---

*Last updated: 2026-02-06*
