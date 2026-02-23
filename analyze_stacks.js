const Database = require('better-sqlite3');
const path = require('path');
const fs = require('fs');

console.log('═══════════════════════════════════════════════════════════════');
console.log('   NANSEN DVN - STACK & PERFORMANCE ANALYSIS (TOP 10)');
console.log('═══════════════════════════════════════════════════════════════\n');

// 1. Setup DB
const dbPath = path.join(__dirname, '../data/dvn_intelligence.db');
const db = new Database(dbPath, { readonly: true });

// 2. Nansen Addresses
const NANSEN_ADDRS = new Set([
    '0x3a4636e9ab975d28d3af808b4e1c9fd936374e30', '0x01f9aad7c53626bf8807d640d9ddf852254d6f63',
    '0xc816afa2f1c4ab615fe735270d1831fa7d067d15', '0x93ac538152e1bc4f093ae5666ee9fd1d84f4f4bf',
    '0x00a979a5d306e9c5f8cf473659e75f8002e06fc8', '0x534c6b3e6805e9287ff1d49c349d5f7a01b9b7f5',
    '0x57555da46d20f39bc6795bcd6ff50ce425a0e5af', '0x13feb7234ff60a97af04477d6421415766753ba3'
]);

// 3. Load DVN Names from dvns.txt
console.log('[Step 0] Loading DVN Registry...');
const dvnRegistryPath = path.join(__dirname, '../dvns.txt');
let DVN_NAMES = {
    '0xe9dcf577cf77520e5c83138b7252bd3c53578330': 'Google Cloud',
    '0x5e79603f90b943715c03264ec49102432a488e00': 'Google Cloud',
    '0x2ab9cc2f6d58a1836173d1547370a26d17337346': 'Google Cloud',
    '0x7153b821421a9e6900f6c23ce064972e90928d17': 'Google Cloud',
    '0x589dedbd617e0cbcb916a9223f4d1300c294236b': 'Google Cloud (Alt)',
};

try {
    const rawData = fs.readFileSync(dvnRegistryPath, 'utf8');
    const registry = JSON.parse(rawData);

    // Iterate over all chains and merge DVN mappings
    for (const chainKey in registry) {
        const chainData = registry[chainKey];
        if (chainData.dvns) {
            for (const [addr, info] of Object.entries(chainData.dvns)) {
                if (info.canonicalName) {
                    DVN_NAMES[addr.toLowerCase()] = info.canonicalName;
                }
            }
        }
    }
    console.log(`Loaded ${Object.keys(DVN_NAMES).length} DVN names from registry.`);
} catch (e) {
    console.error('Failed to load name registry:', e.message);
}

// 4. Memory-Safe Chunked Strategy
console.log('[Step 1] Finding Nansen Transaction Hashes...');
// Flatten Nansen addresses for query
const nansenList = Array.from(NANSEN_ADDRS).map(a => `'${a}'`).join(',');
const txHashQuery = `SELECT DISTINCT tx_hash FROM dvn_attribution WHERE dvn_address IN (${nansenList})`;
const txHashes = db.prepare(txHashQuery).all().map(r => r.tx_hash);

console.log(`Found ${txHashes.length} distinct Nansen transactions.`);

const stats = {
    partners: {},
    stacks: {},
    chains: {},
};

// Chunk size
const CHUNK_SIZE = 1000;
let validLatencyTxs = 0;

console.log('[Step 2] Processing in chunks...');

for (let i = 0; i < txHashes.length; i += CHUNK_SIZE) {
    const chunk = txHashes.slice(i, i + CHUNK_SIZE);
    const placeholders = chunk.map(() => '?').join(',');

    // A. Get all DVN attributions for this batch
    const attributions = db.prepare(`SELECT tx_hash, dvn_address FROM dvn_attribution WHERE tx_hash IN (${placeholders})`).all(...chunk);

    // B. Get Metadata for this batch
    const metadata = db.prepare(`SELECT tx_hash, source_chain_name, latency_seconds FROM transactions WHERE tx_hash IN (${placeholders})`).all(...chunk);

    // Map Metadata
    const metaMap = new Map();
    for (const m of metadata) metaMap.set(m.tx_hash, m);

    // Group Attributions by Hash
    const grouped = new Map();
    for (const attr of attributions) {
        if (!grouped.has(attr.tx_hash)) grouped.set(attr.tx_hash, []);
        grouped.get(attr.tx_hash).push(attr.dvn_address.toLowerCase());
    }

    // Process Batch
    for (const txHash of chunk) {
        const dvns = grouped.get(txHash) || [];
        const txMeta = metaMap.get(txHash);
        if (!txMeta) continue; // Should not happen

        const partners = [];
        for (const addr of dvns) {
            if (NANSEN_ADDRS.has(addr)) continue;
            partners.push(addr);

            // Partner Stats
            if (!stats.partners[addr]) stats.partners[addr] = { count: 0, total_latency: 0, valid_latency_count: 0 };
            stats.partners[addr].count++;

            if (txMeta.latency_seconds) {
                const lat = Number(txMeta.latency_seconds);
                if (!isNaN(lat) && lat > 0) {
                    stats.partners[addr].total_latency += lat;
                    stats.partners[addr].valid_latency_count++;
                }
            }
        }

        // Stack Stats
        partners.sort();
        const stackKey = partners.length > 0
            ? partners.map(p => DVN_NAMES[p] || p.slice(0, 6) + '...').join(' + ')
            : 'Nansen Solo';

        if (!stats.stacks[stackKey]) stats.stacks[stackKey] = { count: 0, total_latency: 0, valid_latency_count: 0 };
        stats.stacks[stackKey].count++;

        if (txMeta.latency_seconds) {
            const lat = Number(txMeta.latency_seconds);
            if (!isNaN(lat) && lat > 0) {
                stats.stacks[stackKey].total_latency += lat;
                stats.stacks[stackKey].valid_latency_count++;
                validLatencyTxs++;
            }
        }

        // Chain Stats
        if (!stats.chains[txMeta.source_chain_name]) stats.chains[txMeta.source_chain_name] = { txs: 0, total_latency: 0 };
        stats.chains[txMeta.source_chain_name].txs++;
        if (txMeta.latency_seconds) stats.chains[txMeta.source_chain_name].total_latency += Number(txMeta.latency_seconds);
    }

    if (i % 5000 === 0) console.log(`Processed ${Math.min(i + CHUNK_SIZE, txHashes.length)} transactions...`);
}

// OUTPUT
console.log(`\n🏆 TOP 10 DVN PARTNERS (Who Nansen works with)`);
Object.entries(stats.partners)
    .sort((a, b) => b[1].count - a[1].count)
    .slice(0, 10)
    .forEach(([addr, data]) => {
        const name = DVN_NAMES[addr] || `Unknown (${addr.slice(0, 6)}...)`;
        console.log(`   ${name}: ${data.count} txs`);
    });

console.log(`\n⚡ TOP 10 STACK PERFORMANCE (Volume & Latency)`);
Object.entries(stats.stacks)
    .sort((a, b) => b[1].count - a[1].count)
    .slice(0, 10)
    .forEach(([stack, data]) => {
        const avgLatency = data.valid_latency_count > 0
            ? (data.total_latency / data.valid_latency_count)
            : 0;
        console.log(`   [Nansen + ${stack}]: ${avgLatency.toFixed(1)}s avg latency (${data.count} txs, ${data.valid_latency_count} measured)`);
    });

console.log(`\n🌐 CHAIN PERFORMANCE (Top 10)`);
Object.entries(stats.chains)
    .sort((a, b) => b[1].txs - a[1].txs)
    .slice(0, 10)
    .forEach(([chain, data]) => {
        const avgLatency = data.total_latency / data.txs;
        console.log(`   ${chain}: ${avgLatency.toFixed(1)}s avg (${data.txs} txs)`);
    });
