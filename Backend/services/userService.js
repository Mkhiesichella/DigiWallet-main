/**
 * User Service
 * Business logic untuk operasi user
 */

const { pool } = require("../database/config");
const { ERROR_MESSAGES } = require("../utils/respons");
const { toTitleCase } = require("../utils/capitalize");

class UserService {
    /**
     * Get user by email (for login)
     */
    async getUserByEmail(email) {
        const result = await pool.query(
            "SELECT * FROM users WHERE email = $1",
            [email],
        );
        return result.rows.length > 0 ? result.rows[0] : null;
    }

    /**
     * Create new user
     */
    async createUser(userData) {
        const { name, email, password, phone_number, role } = userData;
        if (!password) {
            const error = new Error("Password wajib diisi");
            error.status = 400;
            throw error;
        }
        const fixedName = toTitleCase(name);
        const existing = await pool.query(
            "SELECT id FROM users WHERE email = $1",
            [email],
        );
        if (existing.rows.length > 0) {
            const error = new Error(ERROR_MESSAGES.USER_ALREADY_EXISTS);
            error.status = 409;
            throw error;
        }
        const bcrypt = require("bcryptjs");
        const hashedPassword = await bcrypt.hash(password, 10);
        let fixedPhone = phone_number;
        if (phone_number && typeof phone_number === "string") {
            fixedPhone = phone_number.replace(/^0/, "+62");
        }
        const result = await pool.query(
            "INSERT INTO users (name, email, password, phone_number, balance, role) VALUES ($1, $2, $3, $4, 0, $5) RETURNING id",
            [
                fixedName,
                email,
                hashedPassword,
                fixedPhone || null,
                role || "USER",
            ],
        );
        return this.getUserById(result.rows[0].id);
    }

    /**
     * Get all users with pagination
     */
    async getUsers(
        page = 1,
        limit = 10,
        search = "",
        sortBy = "created_at",
        sortDir = "DESC",
        filters = {},
    ) {
        const offset = (page - 1) * limit;
        const where = [];
        const values = [];
        let idx = 1;

        if (search) {
            where.push(`name ILIKE $${idx++}`);
            values.push(`%${search}%`);
        }
        if (filters.email) {
            where.push(`email ILIKE $${idx++}`);
            values.push(`%${filters.email}%`);
        }
        if (filters.phone_number) {
            where.push(`phone_number ILIKE $${idx++}`);
            values.push(`%${filters.phone_number}%`);
        }
        if (filters.balance_min !== undefined) {
            where.push(`balance >= $${idx++}`);
            values.push(filters.balance_min);
        }
        if (filters.balance_max !== undefined) {
            where.push(`balance <= $${idx++}`);
            values.push(filters.balance_max);
        }
        const whereClause =
            where.length > 0 ? "WHERE " + where.join(" AND ") : "";

        const countResult = await pool.query(
            `SELECT COUNT(*) AS total FROM users ${whereClause}`,
            values,
        );
        const totalItems = parseInt(countResult.rows[0].total);
        const totalPages = Math.ceil(totalItems / limit);

        const rows = await pool.query(
            `SELECT id, name, email, phone_number, balance, role, created_at, updated_at 
             FROM users 
             ${whereClause}
             ORDER BY ${sortBy} ${sortDir} 
             LIMIT $${idx++} OFFSET $${idx++}`,
            [...values, limit, offset],
        );
        return {
            data: rows.rows,
            pagination: { totalItems, totalPages, currentPage: page, limit },
        };
    }

    /**
     * Get user by ID
     */
    async getUserById(id) {
        const result = await pool.query(
            `SELECT id, name, email, phone_number, balance, role, created_at, updated_at 
             FROM users WHERE id = $1`,
            [id],
        );
        if (result.rows.length === 0) {
            const error = new Error(ERROR_MESSAGES.USER_NOT_FOUND);
            error.status = 404;
            throw error;
        }
        return result.rows[0];
    }

    /**
     * Update user
     */
    async updateUser(id, userData) {
        await this.getUserById(id);
        const { name, email, password, phone_number, balance, role } = userData;
        if (email) {
            const existing = await pool.query(
                "SELECT id FROM users WHERE email = $1 AND id != $2",
                [email, id],
            );
            if (existing.rows.length > 0) {
                const error = new Error(ERROR_MESSAGES.USER_ALREADY_EXISTS);
                error.status = 409;
                throw error;
            }
        }
        const updates = [];
        const values = [];
        let idx = 1;

        if (name !== undefined) {
            updates.push(`name = $${idx++}`);
            values.push(name);
        }
        if (email !== undefined) {
            updates.push(`email = $${idx++}`);
            values.push(email);
        }
        if (password !== undefined) {
            const bcrypt = require("bcryptjs");
            const hashedPassword = await bcrypt.hash(password, 10);
            updates.push(`password = $${idx++}`);
            values.push(hashedPassword);
        }
        if (phone_number !== undefined) {
            updates.push(`phone_number = $${idx++}`);
            values.push(phone_number);
        }
        if (balance !== undefined) {
            updates.push(`balance = $${idx++}`);
            values.push(balance);
        }
        if (role !== undefined) {
            updates.push(`role = $${idx++}`);
            values.push(role);
        }

        if (updates.length > 0) {
            values.push(id);
            await pool.query(
                `UPDATE users SET ${updates.join(", ")} WHERE id = $${idx}`,
                values,
            );
        }
        return this.getUserById(id);
    }

    /**
     * Delete user
     */
    async deleteUser(id) {
        await this.getUserById(id);
        const transactions = await pool.query(
            "SELECT id FROM transactions WHERE user_id = $1 LIMIT 1",
            [id],
        );
        if (transactions.rows.length > 0) {
            const error = new Error(
                "User tidak dapat dihapus karena sudah memiliki transaksi",
            );
            error.status = 400;
            throw error;
        }
        await pool.query("DELETE FROM users WHERE id = $1", [id]);
        return true;
    }

    /**
     * Deduct user balance (used inside a transaction with a client)
     */
    async deductBalance(client, userId, amount) {
        const users = await client.query(
            "SELECT id, balance FROM users WHERE id = $1 FOR UPDATE",
            [userId],
        );
        if (users.rows.length === 0) {
            const error = new Error(ERROR_MESSAGES.USER_NOT_FOUND);
            error.status = 404;
            throw error;
        }
        const user = users.rows[0];
        const currentBalance = parseFloat(user.balance);
        if (currentBalance < amount) {
            const error = new Error(ERROR_MESSAGES.INSUFFICIENT_BALANCE);
            error.status = 400;
            throw error;
        }
        const newBalance = currentBalance - amount;
        await client.query("UPDATE users SET balance = $1 WHERE id = $2", [
            newBalance,
            userId,
        ]);
        return { ...user, balance: newBalance };
    }

    /**
     * Add balance to user (for top up)
     */
    async addBalance(userId, amount) {
        const user = await this.getUserById(userId);
        const previousBalance = parseFloat(user.balance);
        await pool.query(
            "UPDATE users SET balance = balance + $1 WHERE id = $2",
            [amount, userId],
        );
        const updatedUser = await this.getUserById(userId);
        return {
            ...updatedUser,
            previous_balance: previousBalance.toFixed(2),
            top_up_amount: parseFloat(amount).toFixed(2),
        };
    }
}

module.exports = new UserService();
