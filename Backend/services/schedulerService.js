/**
 * Scheduler Service
 * Menangani background jobs periodik, termasuk auto-complete transaksi PENDING.
 */

const { pool } = require("../database/config");

const AUTO_COMPLETE_MINUTES = 1;

async function autoCompleteOldPendingTransactions() {
    try {
        const result = await pool.query(
            `UPDATE transactions
             SET status = 'SUCCESS',
                 notes  = 'Transaksi otomatis diselesaikan (scheduler)'
             WHERE status = 'PENDING'
               AND created_at <= NOW() - ($1 || ' minutes')::INTERVAL`,
            [AUTO_COMPLETE_MINUTES],
        );
        if (result.rowCount > 0) {
            console.log(
                `[Scheduler] Auto-completed ${result.rowCount} PENDING transaction(s) to SUCCESS.`,
            );
        }
    } catch (error) {
        console.error(
            "[Scheduler] Error auto-completing transactions:",
            error.message,
        );
    }
}

function startScheduler() {
    console.log(
        `[Scheduler] Started — auto-complete PENDING after ${AUTO_COMPLETE_MINUTES} minute(s).`,
    );
    autoCompleteOldPendingTransactions();
    setInterval(autoCompleteOldPendingTransactions, 60 * 1000);
}

module.exports = { startScheduler };
