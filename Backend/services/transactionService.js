// Import harus di atas
const { pool } = require("../database/config");
const { ERROR_MESSAGES } = require("../utils/respons");

const TAX_RATE = 0.11;

class TransactionService {
    async deleteTransaction(id) {
        const client = await pool.connect();
        try {
            await client.query("BEGIN");
            const transactions = await client.query(
                "SELECT * FROM transactions WHERE id = $1",
                [id],
            );
            if (transactions.rows.length === 0) {
                const error = new Error(ERROR_MESSAGES.TRANSACTION_NOT_FOUND);
                error.status = 404;
                throw error;
            }
            await client.query("DELETE FROM transactions WHERE id = $1", [id]);
            await client.query("COMMIT");
        } catch (error) {
            await client.query("ROLLBACK");
            throw error;
        } finally {
            client.release();
        }
    }

    async refundTransaction(id) {
        const client = await pool.connect();
        try {
            await client.query("BEGIN");
            const transactions = await client.query(
                "SELECT * FROM transactions WHERE id = $1 FOR UPDATE",
                [id],
            );
            if (transactions.rows.length === 0) {
                const error = new Error(ERROR_MESSAGES.TRANSACTION_NOT_FOUND);
                error.status = 404;
                throw error;
            }
            const transaction = transactions.rows[0];
            if (transaction.status === "REFUNDED") {
                const error = new Error("Transaksi sudah direfund sebelumnya");
                error.status = 400;
                throw error;
            }
            if (transaction.status !== "SUCCESS") {
                const error = new Error(
                    "Hanya transaksi SUCCESS yang dapat direfund",
                );
                error.status = 400;
                throw error;
            }

            await client.query(
                "UPDATE users SET balance = balance + $1 WHERE id = $2",
                [transaction.amount, transaction.user_id],
            );
            const users = await client.query(
                "SELECT balance FROM users WHERE id = $1",
                [transaction.user_id],
            );
            await client.query(
                "UPDATE transactions SET status = 'REFUNDED', notes = 'Transaksi direfund dan dana dikembalikan' WHERE id = $1",
                [id],
            );
            try {
                await client.query(
                    "UPDATE rawtext SET status = 'REFUNDED', updated_at = CURRENT_TIMESTAMP WHERE transaction_id = $1",
                    [id],
                );
            } catch (err) {
                console.error("Error updating rawtext status:", err);
            }

            await client.query("COMMIT");

            const updatedTransaction = await this.getTransactionById(id);
            return {
                ...updatedTransaction,
                refunded_amount: parseFloat(transaction.amount).toFixed(2),
                user_new_balance: parseFloat(users.rows[0].balance).toFixed(2),
            };
        } catch (error) {
            await client.query("ROLLBACK");
            throw error;
        } finally {
            client.release();
        }
    }

    generateReceiptText(transaction, product, user, subtotal, tax) {
        const lines = [
            "================================",
            "       DIGIWALLET RECEIPT",
            "================================",
            "",
            `User: ${user.name}`,
            `Email: ${user.email}`,
            "",
            `Product: ${product.name}`,
            `Type: ${product.type}`,
            `Customer No: ${transaction.customer_number}`,
            "",
            `Reference: ${transaction.reference_number}`,
            `Status: ${transaction.status}`,
            "",
            "--------------------------------",
            "BILL DETAIL",
            "--------------------------------",
            `Subtotal  : Rp ${subtotal.toLocaleString("id-ID", { minimumFractionDigits: 2 })}`,
            `Tax (11%) : Rp ${tax.toLocaleString("id-ID", { minimumFractionDigits: 2 })}`,
            "--------------------------------",
            `Total     : Rp ${transaction.amount.toLocaleString("id-ID", { minimumFractionDigits: 2 })}`,
            "--------------------------------",
            "",
            `Date: ${new Date().toLocaleString("id-ID")}`,
            "",
            "Thank you for using DigiWallet",
            "================================",
        ];
        return lines.join("\n");
    }

    async saveReceiptToRawtext(
        client,
        transaction,
        user,
        product,
        subtotal,
        tax,
    ) {
        const receiptText = this.generateReceiptText(
            transaction,
            product,
            user,
            subtotal,
            tax,
        );
        const receiptBlob = Buffer.from(receiptText, "utf8");

        // PostgreSQL uses INSERT ... ON CONFLICT instead of ON DUPLICATE KEY UPDATE
        await client.query(
            `INSERT INTO rawtext 
             (transaction_id, user_id, product_id, product_name, product_type, customer_number, subtotal, tax_amount, total_amount, reference_number, status, receipt_text, receipt_blob)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
             ON CONFLICT (transaction_id) DO UPDATE
             SET status = EXCLUDED.status,
                 receipt_text = EXCLUDED.receipt_text,
                 receipt_blob = EXCLUDED.receipt_blob,
                 updated_at = CURRENT_TIMESTAMP`,
            [
                transaction.id || 0,
                user.id,
                product.id,
                product.name,
                product.type,
                transaction.customer_number,
                subtotal,
                tax,
                transaction.amount,
                transaction.reference_number,
                transaction.status,
                receiptText,
                receiptBlob,
            ],
        );
    }

    generateReferenceNumber() {
        const timestamp = Date.now().toString();
        const random = Math.random().toString(36).substring(2, 8).toUpperCase();
        return `TRX${timestamp}${random}`;
    }

    async createTransaction(transactionData) {
        const { user_id, product_id, customer_number } = transactionData;
        const client = await pool.connect();

        try {
            await client.query("BEGIN");

            const users = await client.query(
                "SELECT id, name, balance FROM users WHERE id = $1 FOR UPDATE",
                [user_id],
            );
            if (users.rows.length === 0) {
                const error = new Error(ERROR_MESSAGES.USER_NOT_FOUND);
                error.status = 404;
                throw error;
            }
            const user = users.rows[0];

            const products = await client.query(
                "SELECT id, name, type, price, is_active FROM products WHERE id = $1",
                [product_id],
            );
            if (products.rows.length === 0) {
                const error = new Error(ERROR_MESSAGES.PRODUCT_NOT_FOUND);
                error.status = 404;
                throw error;
            }
            const product = products.rows[0];

            if (!product.is_active) {
                const error = new Error(ERROR_MESSAGES.PRODUCT_NOT_ACTIVE);
                error.status = 400;
                throw error;
            }

            const subtotal = parseFloat(product.price);
            const tax = subtotal * TAX_RATE;
            const amount = subtotal + tax;
            const currentBalance = parseFloat(user.balance);

            if (currentBalance < amount) {
                const error = new Error(ERROR_MESSAGES.INSUFFICIENT_BALANCE);
                error.status = 400;
                throw error;
            }

            const referenceNumber = this.generateReferenceNumber();
            const newBalance = currentBalance - amount;

            await client.query("UPDATE users SET balance = $1 WHERE id = $2", [
                newBalance,
                user_id,
            ]);

            const result = await client.query(
                `INSERT INTO transactions 
                 (user_id, product_id, customer_number, amount, status, reference_number) 
                 VALUES ($1, $2, $3, $4, 'PENDING', $5) RETURNING id`,
                [user_id, product_id, customer_number, amount, referenceNumber],
            );
            const insertedId = result.rows[0].id;

            try {
                await this.saveReceiptToRawtext(
                    client,
                    {
                        id: insertedId,
                        customer_number,
                        amount,
                        reference_number: referenceNumber,
                        status: "PENDING",
                    },
                    user,
                    product,
                    subtotal,
                    tax,
                );
            } catch (err) {
                console.error("Error saving receipt to rawtext:", err);
            }

            await client.query("COMMIT");

            const createdTransaction =
                await this.getTransactionById(insertedId);
            createdTransaction.subtotal = subtotal.toFixed(2);
            createdTransaction.tax = tax.toFixed(2);
            createdTransaction.tax_rate = "11%";

            // Auto-complete after 1 minute
            setTimeout(
                async () => {
                    try {
                        const current = await pool.query(
                            "SELECT status FROM transactions WHERE id = $1",
                            [insertedId],
                        );
                        if (
                            current.rows.length > 0 &&
                            current.rows[0].status === "PENDING"
                        ) {
                            await pool.query(
                                "UPDATE transactions SET status = 'SUCCESS', notes = 'Transaksi otomatis diselesaikan' WHERE id = $1",
                                [insertedId],
                            );
                            console.log(
                                `Transaction ${insertedId} auto-completed to SUCCESS`,
                            );
                        }
                    } catch (err) {
                        console.error(
                            `Error auto-completing transaction ${insertedId}:`,
                            err,
                        );
                    }
                },
                1 * 60 * 1000,
            );

            return createdTransaction;
        } catch (error) {
            await client.query("ROLLBACK");
            if (error.status) throw error;
            console.error("Transaction error:", error);
            const transactionError = new Error(
                ERROR_MESSAGES.TRANSACTION_FAILED,
            );
            transactionError.status = 500;
            throw transactionError;
        } finally {
            client.release();
        }
    }

    async getTransactionById(id) {
        const result = await pool.query(
            `SELECT t.id, t.user_id, t.product_id, t.customer_number, t.amount,
                    t.status, t.reference_number, t.notes, t.created_at, t.updated_at,
                    u.name AS user_name, u.email AS user_email,
                    p.name AS product_name, p.type AS product_type
             FROM transactions t
             JOIN users u ON t.user_id = u.id
             JOIN products p ON t.product_id = p.id
             WHERE t.id = $1`,
            [id],
        );
        if (result.rows.length === 0) {
            const error = new Error(ERROR_MESSAGES.TRANSACTION_NOT_FOUND);
            error.status = 404;
            throw error;
        }
        const transaction = result.rows[0];
        const amount = parseFloat(transaction.amount);
        const subtotal = amount / (1 + TAX_RATE);
        const tax = amount - subtotal;
        const {
            id: transactionId,
            user_id,
            user_email,
            product_id,
            ...filteredTransaction
        } = transaction;
        return {
            ...filteredTransaction,
            subtotal: subtotal.toFixed(2),
            tax: tax.toFixed(2),
            receipt: this.formatReceipt(transaction),
        };
    }

    async getTransactionByReference(referenceNumber) {
        const result = await pool.query(
            `SELECT t.id, t.user_id, t.product_id, t.customer_number, t.amount,
                    t.status, t.reference_number, t.notes, t.created_at, t.updated_at,
                    u.name AS user_name, u.email AS user_email,
                    p.name AS product_name, p.type AS product_type
             FROM transactions t
             JOIN users u ON t.user_id = u.id
             JOIN products p ON t.product_id = p.id
             WHERE t.reference_number = $1`,
            [referenceNumber],
        );
        if (result.rows.length === 0) {
            const error = new Error(ERROR_MESSAGES.TRANSACTION_NOT_FOUND);
            error.status = 404;
            throw error;
        }
        const transaction = result.rows[0];
        const amount = parseFloat(transaction.amount);
        const subtotal = amount / (1 + TAX_RATE);
        const tax = amount - subtotal;
        const {
            id: transactionId,
            user_id,
            user_email,
            ...filteredTransaction
        } = transaction;
        return {
            ...filteredTransaction,
            subtotal: subtotal.toFixed(2),
            tax: tax.toFixed(2),
            receipt: this.formatReceipt(transaction),
        };
    }

    async getTransactions(options = {}) {
        const {
            page = 1,
            limit = 5,
            user_id = null,
            product_id = null,
            status = null,
            start_date = null,
            end_date = null,
        } = options;
        const offset = (page - 1) * limit;
        const conditions = [];
        const values = [];
        let idx = 1;

        if (user_id) {
            conditions.push(`t.user_id = $${idx++}`);
            values.push(user_id);
        }
        if (product_id) {
            conditions.push(`t.product_id = $${idx++}`);
            values.push(product_id);
        }
        if (status) {
            conditions.push(`t.status = $${idx++}`);
            values.push(status);
        }
        if (start_date) {
            conditions.push(`t.created_at >= $${idx++}`);
            values.push(start_date);
        }
        if (end_date) {
            conditions.push(`t.created_at <= $${idx++}`);
            values.push(end_date + " 23:59:59");
        }

        const whereClause =
            conditions.length > 0 ? "WHERE " + conditions.join(" AND ") : "";

        const countResult = await pool.query(
            `SELECT COUNT(*) AS total FROM transactions t ${whereClause}`,
            values,
        );
        const totalItems = parseInt(countResult.rows[0].total);
        const totalPages = Math.ceil(totalItems / limit);

        const rows = await pool.query(
            `SELECT t.id, t.user_id, t.product_id, t.customer_number, t.amount,
                    t.status, t.reference_number, t.notes, t.created_at, t.updated_at,
                    u.name AS user_name, u.email AS user_email,
                    p.name AS product_name, p.type AS product_type
             FROM transactions t
             JOIN users u ON t.user_id = u.id
             JOIN products p ON t.product_id = p.id
             ${whereClause}
             ORDER BY t.created_at DESC
             LIMIT $${idx++} OFFSET $${idx++}`,
            [...values, limit, offset],
        );
        return {
            data: rows.rows,
            pagination: { totalItems, totalPages, currentPage: page, limit },
        };
    }

    async getTransactionsByUser(userId, options = {}) {
        return this.getTransactions({ ...options, user_id: userId });
    }

    async cancelTransaction(id) {
        const client = await pool.connect();
        try {
            await client.query("BEGIN");
            const transactions = await client.query(
                "SELECT * FROM transactions WHERE id = $1 FOR UPDATE",
                [id],
            );
            if (transactions.rows.length === 0) {
                const error = new Error(ERROR_MESSAGES.TRANSACTION_NOT_FOUND);
                error.status = 404;
                throw error;
            }
            const transaction = transactions.rows[0];

            if (
                transaction.status === "FAILED" &&
                transaction.notes &&
                transaction.notes.includes("Dibatalkan")
            ) {
                const error = new Error(
                    "Transaksi sudah dibatalkan sebelumnya",
                );
                error.status = 400;
                throw error;
            }
            if (transaction.status !== "PENDING") {
                const error = new Error(
                    "Hanya transaksi PENDING yang dapat dibatalkan",
                );
                error.status = 400;
                throw error;
            }

            await client.query(
                "UPDATE users SET balance = balance + $1 WHERE id = $2",
                [transaction.amount, transaction.user_id],
            );
            const users = await client.query(
                "SELECT balance FROM users WHERE id = $1",
                [transaction.user_id],
            );
            await client.query(
                "UPDATE transactions SET status = 'FAILED', notes = 'Dibatalkan dan dana dikembalikan' WHERE id = $1",
                [id],
            );
            try {
                await client.query(
                    "UPDATE rawtext SET status = 'FAILED', updated_at = CURRENT_TIMESTAMP WHERE transaction_id = $1",
                    [id],
                );
            } catch (err) {
                console.error("Error updating rawtext status:", err);
            }

            await client.query("COMMIT");
            const updatedTransaction = await this.getTransactionById(id);
            return {
                ...updatedTransaction,
                refunded_amount: parseFloat(transaction.amount).toFixed(2),
                user_new_balance: parseFloat(users.rows[0].balance).toFixed(2),
            };
        } catch (error) {
            await client.query("ROLLBACK");
            throw error;
        } finally {
            client.release();
        }
    }

    async completeTransaction(id) {
        const client = await pool.connect();
        try {
            await client.query("BEGIN");
            const transactions = await client.query(
                "SELECT * FROM transactions WHERE id = $1 FOR UPDATE",
                [id],
            );
            if (transactions.rows.length === 0) {
                const error = new Error(ERROR_MESSAGES.TRANSACTION_NOT_FOUND);
                error.status = 404;
                throw error;
            }
            const transaction = transactions.rows[0];

            if (transaction.status === "SUCCESS") {
                const error = new Error("Transaksi sudah berstatus SUCCESS");
                error.status = 400;
                throw error;
            }
            if (
                transaction.status === "FAILED" ||
                transaction.status === "REFUNDED"
            ) {
                const error = new Error(
                    "Transaksi yang sudah dibatalkan atau direfund tidak dapat diselesaikan",
                );
                error.status = 400;
                throw error;
            }
            if (transaction.status !== "PENDING") {
                const error = new Error(
                    "Hanya transaksi PENDING yang dapat diselesaikan",
                );
                error.status = 400;
                throw error;
            }

            await client.query(
                "UPDATE transactions SET status = 'SUCCESS', notes = 'Transaksi diselesaikan oleh admin' WHERE id = $1",
                [id],
            );
            try {
                await client.query(
                    "UPDATE rawtext SET status = 'SUCCESS', updated_at = CURRENT_TIMESTAMP WHERE transaction_id = $1",
                    [id],
                );
            } catch (err) {
                console.error("Error updating rawtext status:", err);
            }

            await client.query("COMMIT");
            return await this.getTransactionById(id);
        } catch (error) {
            await client.query("ROLLBACK");
            throw error;
        } finally {
            client.release();
        }
    }

    formatReceipt(transaction) {
        const date = new Date(transaction.created_at);
        const formattedDate = date.toLocaleDateString("id-ID", {
            year: "numeric",
            month: "long",
            day: "numeric",
        });
        const formattedTime = date.toLocaleTimeString("id-ID", {
            hour: "2-digit",
            minute: "2-digit",
            second: "2-digit",
        });
        const amount = parseFloat(transaction.amount);
        const subtotal = amount / (1 + TAX_RATE);
        const tax = amount - subtotal;
        const formatRupiah = (value) =>
            `Rp ${parseFloat(value).toLocaleString("id-ID", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

        const receipt = [
            "DIGIWALLET PPOB - Struk Transaksi",
            "",
            `Tanggal         : ${formattedDate}`,
            `Waktu           : ${formattedTime}`,
            `No. Referensi   : ${transaction.reference_number}`,
            `Status          : ${transaction.status}`,
            "",
            `Pelanggan       : ${transaction.user_name}`,
            "",
            `Produk          : ${transaction.product_name}`,
            `Kategori        : ${transaction.product_type}`,
            `No. Pelanggan   : ${transaction.customer_number}`,
            "",
            `Subtotal        : ${formatRupiah(subtotal)}`,
            `Pajak (11%)     : ${formatRupiah(tax)}`,
            `Total Bayar     : ${formatRupiah(amount)}`,
            "",
            "Terima kasih telah menggunakan DigiWallet",
        ];
        if (transaction.notes) receipt.push(`Catatan: ${transaction.notes}`);
        return receipt;
    }

    async getReceipt(transactionId) {
        const result = await pool.query(
            `SELECT id, transaction_id, user_id, product_id, product_name, product_type, customer_number,
                    subtotal, tax_amount, total_amount, reference_number, status, receipt_text, created_at, updated_at
             FROM rawtext WHERE transaction_id = $1`,
            [transactionId],
        );
        if (result.rows.length === 0) {
            const error = new Error("Receipt tidak ditemukan");
            error.status = 404;
            throw error;
        }
        return result.rows[0];
    }
}

module.exports = new TransactionService();
