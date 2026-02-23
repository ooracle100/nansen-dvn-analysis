/**
 * FRESH NANSEN DVN ANALYSIS - Zero Assumption
 * 
 * This script extracts ONLY verifiable facts from the database.
 * No external claims, no assumptions.
 */

const Database = require('better-sqlite3');
const path = require('path');
const fs = require('fs');

const db = new Database(path.join(__dirname, '../data/dvn_intelligence.db'), { readonly: true });

console.log('═══════════════════════════════════════════════════════════════');
console.log('   FRESH NANSEN DVN ANALYSIS (ZERO ASSUMPTION)');
console.log('   Generated: ' + new Date().toISOString());
console.log('═══════════════════════════════════════════════════════════════\n');

// Known Nansen DVN addresses (ALL EVM chains from dvns.txt registry)
const NANSEN_ADDRS = [
    // Ethereum, Ink
    '0x3a4636e9ab975d28d3af808b4e1c9fd936374e30',
    // Polygon
    '0x0a8618f71db88ab5d0caf0610ede19f0ab8817c5',
    // Fantom
    '0x57555da46d20f39bc6795bcd6ff50ce425a0e5af',
    // Sei
    '0xf85f51c1d5b4de2446d99b104acfca7ff63bd3ad',
    // Bera
    '0x00a979a5d306e9c5f8cf473659e75f8002e06fc8',
    // Tron
    '0xaca0e85588ae161b15e953eeab105c1b73c60f54',
    // BSC
    '0x534c6b3e6805e9287ff1d49c349d5f7a01b9b7f5',
    // Unichain
    '0x144c6a7a17781e165f430b18f0680c5b3e3713e2',
    // Hyperliquid
    '0xcfe987ebff7612b53d145dd70ee24d00e12d6a1f',
    // Peaq
    '0xc2a0c36f5939a14966705c7cec813163faeea1f0',
    // Gnosis
    '0x13feb7234ff60a97af04477d6421415766753ba3',
    // Arbitrum
    '0x01f9aad7c53626bf8807d640d9ddf852254d6f63',
    // Sonic
    '0x64d684840881b45869b0c72b17aa911a3fc4305e',
    // Base
    '0x93ac538152e1bc4f093ae5666ee9fd1d84f4f4bf',
    // Optimism
    '0x3b0531eb02ab4ad72e7a531180beef9493a00dd2',
    // Nexera
    '0xf007f1fef50c0acaf4418741454bcaeaecb96b87',
    // Avalanche
    '0xc816afa2f1c4ab615fe735270d1831fa7d067d15',
    // Mantle
    '0x58620c352dd33eaaa2f6513877515453e20e8656'
].map(a => a.toLowerCase());

const nansenPlaceholders = NANSEN_ADDRS.map(a => `'${a}'`).join(',');

// Load DVN registry for name resolution
console.log('[1/6] Loading DVN Name Registry...');
const DVN_NAMES = {};
try {
    const raw = fs.readFileSync(path.join(__dirname, '../dvns.txt'), 'utf8');
    const reg = JSON.parse(raw);
    for (const chain in reg) {
        if (reg[chain].dvns) {
            for (const [addr, info] of Object.entries(reg[chain].dvns)) {
                if (info.canonicalName) {
                    DVN_NAMES[addr.toLowerCase()] = info.canonicalName;
                }
            }
        }
    }
    console.log(`   Loaded ${Object.keys(DVN_NAMES).length} DVN names.\n`);
} catch (e) {
    console.log('   [WARN] Could not load DVN registry:', e.message);
}

// ═══════════════════════════════════════════════════════════════
// METRIC 1: Total Transaction Count
// ═══════════════════════════════════════════════════════════════
console.log('[2/6] Counting Nansen Transactions...');
const totalTxs = db.prepare(`
    SELECT COUNT(DISTINCT tx_hash) as count 
    FROM dvn_attribution 
    WHERE dvn_address IN (${nansenPlaceholders})
`).get();
console.log(`   ✓ Total Nansen DVN Transactions: ${totalTxs.count.toLocaleString()}\n`);

// ═══════════════════════════════════════════════════════════════
// METRIC 2: Top OApps Verified by Nansen
// ═══════════════════════════════════════════════════════════════
console.log('[3/6] Top OApps Verified by Nansen...');
const topOApps = db.prepare(`
    SELECT t.oapp_address, t.token_symbol, COUNT(DISTINCT t.tx_hash) as tx_count
    FROM transactions t
    WHERE t.tx_hash IN (
        SELECT DISTINCT tx_hash FROM dvn_attribution WHERE dvn_address IN (${nansenPlaceholders})
    )
    GROUP BY t.oapp_address
    ORDER BY tx_count DESC
    LIMIT 10
`).all();

console.log('   Top 10 OApps:');
topOApps.forEach((o, i) => {
    const symbol = o.token_symbol || 'UNKNOWN';
    console.log(`   ${i + 1}. ${o.oapp_address} | ${symbol} | ${o.tx_count.toLocaleString()} txs`);
});
console.log('');

// ═══════════════════════════════════════════════════════════════
// METRIC 3: Top DVN Partners
// ═══════════════════════════════════════════════════════════════
console.log('[4/6] Top DVN Partners (Co-Verifiers)...');
const topPartners = db.prepare(`
    SELECT da2.dvn_address, COUNT(DISTINCT da2.tx_hash) as count
    FROM dvn_attribution da1
    JOIN dvn_attribution da2 ON da1.tx_hash = da2.tx_hash
    WHERE da1.dvn_address IN (${nansenPlaceholders})
      AND da2.dvn_address NOT IN (${nansenPlaceholders})
    GROUP BY da2.dvn_address
    ORDER BY count DESC
    LIMIT 15
`).all();

console.log('   Top 15 DVN Partners:');
topPartners.forEach((p, i) => {
    const name = DVN_NAMES[p.dvn_address.toLowerCase()] || 'Unknown';
    console.log(`   ${i + 1}. ${name} (${p.dvn_address.slice(0, 10)}...) | ${p.count.toLocaleString()} txs`);
});
console.log('');

// ═══════════════════════════════════════════════════════════════
// METRIC 4: Chain Breakdown
// ═══════════════════════════════════════════════════════════════
console.log('[5/6] Source Chain Breakdown...');
const chainBreakdown = db.prepare(`
    SELECT t.source_chain_name, COUNT(DISTINCT t.tx_hash) as count, 
           AVG(t.latency_seconds) as avg_latency
    FROM transactions t
    WHERE t.tx_hash IN (
        SELECT DISTINCT tx_hash FROM dvn_attribution WHERE dvn_address IN (${nansenPlaceholders})
    )
    GROUP BY t.source_chain_name
    ORDER BY count DESC
`).all();

console.log('   Chain Breakdown:');
chainBreakdown.forEach(c => {
    const lat = c.avg_latency ? c.avg_latency.toFixed(1) + 's' : 'N/A';
    console.log(`   - ${c.source_chain_name}: ${c.count.toLocaleString()} txs (avg latency: ${lat})`);
});
console.log('');

// ═══════════════════════════════════════════════════════════════
// METRIC 5: Latency Statistics
// ═══════════════════════════════════════════════════════════════
console.log('[6/6] Overall Latency Statistics...');
const latencyStats = db.prepare(`
    SELECT 
        COUNT(*) as total,
        AVG(latency_seconds) as avg_lat,
        MIN(latency_seconds) as min_lat,
        MAX(latency_seconds) as max_lat
    FROM transactions
    WHERE tx_hash IN (
        SELECT DISTINCT tx_hash FROM dvn_attribution WHERE dvn_address IN (${nansenPlaceholders})
    )
    AND latency_seconds IS NOT NULL AND latency_seconds > 0
`).get();

console.log(`   Transactions with latency data: ${latencyStats.total.toLocaleString()}`);
console.log(`   Average Latency: ${latencyStats.avg_lat?.toFixed(1) || 'N/A'}s`);
console.log(`   Min Latency: ${latencyStats.min_lat}s`);
console.log(`   Max Latency: ${latencyStats.max_lat}s`);
console.log('');

// ═══════════════════════════════════════════════════════════════
// SAVE RESULTS
// ═══════════════════════════════════════════════════════════════
const results = {
    generated_at: new Date().toISOString(),
    methodology: 'ZERO_ASSUMPTION',
    total_nansen_transactions: totalTxs.count,
    top_oapps: topOApps.map(o => ({
        address: o.oapp_address,
        token_symbol: o.token_symbol || 'UNKNOWN',
        tx_count: o.tx_count
    })),
    top_dvn_partners: topPartners.map(p => ({
        address: p.dvn_address,
        name: DVN_NAMES[p.dvn_address.toLowerCase()] || 'Unknown',
        tx_count: p.count
    })),
    chain_breakdown: chainBreakdown.map(c => ({
        chain: c.source_chain_name,
        tx_count: c.count,
        avg_latency_seconds: c.avg_latency ? parseFloat(c.avg_latency.toFixed(1)) : null
    })),
    latency_stats: {
        transactions_with_data: latencyStats.total,
        avg_seconds: latencyStats.avg_lat ? parseFloat(latencyStats.avg_lat.toFixed(1)) : null,
        min_seconds: latencyStats.min_lat,
        max_seconds: latencyStats.max_lat
    }
};

fs.writeFileSync(
    path.join(__dirname, 'fresh_analysis_results.json'),
    JSON.stringify(results, null, 2)
);

console.log('═══════════════════════════════════════════════════════════════');
console.log('   ANALYSIS COMPLETE');
console.log('   Results saved to: fresh_analysis_results.json');
console.log('═══════════════════════════════════════════════════════════════');
