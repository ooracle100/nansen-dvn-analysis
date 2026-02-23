# DVN Analysis Methodology — Mental Guide

## Purpose
This is the comprehensive guide for analyzing any DVN's performance. It documents the correct workflow, common mistakes to avoid, and lessons learned from the Nansen DVN analysis.

---

## Quick Reference: Correct Workflow

```bash
# 1. Extract data from database
node Nansen_Analysis/fresh_analysis.js

# 2. Resolve OApp identities (RPC calls)
node Nansen_Analysis/resolve_oapp_identities.js

# 3. VERIFY via block explorers (CRITICAL - see section below)

# 4. Generate visuals with verified data
python3 Nansen_Analysis/generate_verified_visuals.py
```

---

## Key Lesson: RPC Resolution is NOT Enough

### The Problem
RPC calls to `name()` and `symbol()` methods FAIL for most OApps because they are **OFTAdapter contracts**, not ERC20 tokens.

### What Happens
```
Resolving: 0x7130e2563974219f3dd152575c7468d7c2ad0d96 (ethereum, 2213 txs)
  ⚠ METADATA_FAILED: Contract exists but no ERC20 methods
```

### The Solution: Manual Block Explorer Verification
1. Go to Etherscan/BaseScan/BeraScan
2. Look at **Contract Name** in verified source code
3. Check **Contract Creator** for project identity
4. Review **Transactions** to see what tokens flow through

### Example Verifications

| Address | RPC Result | Block Explorer Reality |
|---------|------------|----------------------|
| `0x7130e256...` | FAILED | **RektOFTAdapter** (Etherscan) |
| `0x4ad11f4d...` | FAILED | **AcuOFTAdapter** (Etherscan) |
| `0xa15d5c95...` | FAILED | **NAVFinance** (BeraScan tx analysis) |
| `0x92db5a14...` | FAILED | **ELSAOFTAdapter** (BaseScan) |
| `0xc5fed7c8...` | SUCCESS | **ACU** (RPC worked) |

---

## Common Mistakes to Avoid

### ❌ Mistake 1: Trusting External Research
**What happened:** ChatGPT and other AI tools claimed addresses were "Stargate V2: USDT/USDC"

**Reality check:**
```
sqlite3 data/dvn_intelligence.db "SELECT COUNT(*) FROM transactions WHERE oapp_address = '0x7130d2a2e510f7690374e64ff9389953930b201f'"
Result: 0
```

**Lesson:** Always verify claims against your actual database.

### ❌ Mistake 2: Conflating Transaction Counts
**What happened:** Previous analysis claimed 18,933 Nansen transactions, but fresh query showed 6,898.

**Why:** The 18k number was total database transactions, not Nansen-specific.

**Correct query:**
```sql
SELECT COUNT(DISTINCT tx_hash) 
FROM dvn_attribution 
WHERE dvn_address IN ('0x00a979a5...', '0x3a4636e9...');
```

### ❌ Mistake 3: Claiming USD Volume Without Price Data
**What happened:** Previous pitch claimed "$7M verified volume"

**Reality:** We don't have reliable price data for most OApps (REKT, NAV, ELSA prices are speculative)

**Lesson:** Only claim transaction counts, not USD volume unless you have verified price feeds.

### ❌ Mistake 4: Assuming OApp = Token
**What happened:** Script assumed OApp address = token address, tried ERC20 methods

**Reality:** OApps are **OFT Adapters** that wrap tokens for cross-chain transfer

**Correct approach:** Look up the OFTAdapter contract → find the underlying token

---

## Database Schema Reference

### Key Tables

```sql
-- Transactions table
SELECT tx_hash, oapp_address, token_symbol, source_chain_name, latency_seconds
FROM transactions;

-- DVN Attribution table (who verified what)
SELECT tx_hash, dvn_address FROM dvn_attribution;
```

### Useful Queries

```sql
-- Count transactions for a specific DVN
SELECT COUNT(DISTINCT tx_hash) 
FROM dvn_attribution 
WHERE dvn_address = '0x00a979a5d306e9c5f8cf473659e75f8002e06fc8';

-- Top OApps verified by a DVN
SELECT t.oapp_address, COUNT(*) as count
FROM transactions t
JOIN dvn_attribution da ON t.tx_hash = da.tx_hash
WHERE da.dvn_address = '0x00a979a5...'
GROUP BY t.oapp_address
ORDER BY count DESC;

-- DVN Partners (co-verifiers)
SELECT da2.dvn_address, COUNT(*) as count
FROM dvn_attribution da1
JOIN dvn_attribution da2 ON da1.tx_hash = da2.tx_hash
WHERE da1.dvn_address = '0x00a979a5...'
  AND da2.dvn_address != '0x00a979a5...'
GROUP BY da2.dvn_address
ORDER BY count DESC;
```

---

## OFT Payload Decoding (For Volume Analysis)

### Structure
```
[32 bytes: Recipient Address] [8 bytes: Amount in Shared Decimals]
```

### Decoding
```javascript
function decodeOFTAmount(payloadHex) {
    const hex = payloadHex.replace('0x', '');
    const amountHex = hex.slice(-16);  // Last 8 bytes
    const amountSD = BigInt('0x' + amountHex);
    return Number(amountSD) / 1e6;  // Shared Decimals = 6
}
```

### Caveat
This gives you token amounts, NOT USD value. You still need price data.

---

## File Organization

### Active Scripts (in `Nansen_Analysis/`)
| File | Purpose |
|------|---------|
| `fresh_analysis.js` | Extract verified metrics from database |
| `resolve_oapp_identities.js` | Attempt RPC resolution (partial success) |
| `generate_verified_visuals.py` | Create SVG charts with verified data |
| `analyze_stacks.js` | Legacy stack analysis (needs data update) |

### Data Files
| File | Purpose |
|------|---------|
| `verified_analysis.json` | Final verified results |
| `fresh_analysis_results.json` | Raw database extraction |
| `oapp_identities.json` | RPC resolution results |

### Archived (in `archive/`)
Contains all obsolete scripts, failed experiments, and docs with wrong claims.

---

## Verification Checklist

Before claiming anything in a pitch deck:

- [ ] Query database directly for exact counts
- [ ] Verify OApp identities via block explorers
- [ ] Cross-reference with project X accounts if needed
- [ ] Check that claimed partners exist in dvn_attribution
- [ ] Document what you CANNOT prove

---

## Summary: The Zero-Assumption Principle

**If you cannot prove it from the database + block explorer, do not claim it.**

Bad: "Nansen secures $7M in Stargate V2 USDT"
Good: "Nansen verified 6,898 transactions, with Acurast (48%) as the dominant OApp"

---

*Document Version: 2.0 | Updated: February 2026 | Lessons from Nansen DVN Analysis*
