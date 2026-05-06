/**
 * Product Service
 * Business logic untuk operasi produk PPOB
 */

const { pool } = require("../database/config");
const { ERROR_MESSAGES } = require("../utils/respons");
const { toTitleCase } = require("../utils/capitalize");

class ProductService {
    async createProduct(productData) {
        const {
            name,
            category_id,
            type,
            price,
            description,
            is_active = true,
        } = productData;
        const fixedName = toTitleCase(name);

        let duplicateQuery = "SELECT id FROM products WHERE name = $1";
        let duplicateParams = [fixedName];
        if (category_id) {
            duplicateQuery += " AND category_id = $2";
            duplicateParams.push(category_id);
        }
        const dupes = await pool.query(duplicateQuery, duplicateParams);
        if (dupes.rows.length > 0) {
            const error = new Error("Produk dengan nama yang sama sudah ada.");
            error.status = 409;
            throw error;
        }

        if (category_id) {
            const category = await pool.query(
                "SELECT id FROM categories WHERE id = $1",
                [category_id],
            );
            if (category.rows.length === 0) {
                const error = new Error("Category tidak ditemukan");
                error.status = 404;
                throw error;
            }
        }

        const result = await pool.query(
            `INSERT INTO products (name, category_id, type, price, description, is_active) 
             VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
            [
                fixedName,
                category_id || null,
                type,
                price,
                description || null,
                is_active,
            ],
        );
        return this.getProductById(result.rows[0].id);
    }

    async getProducts(options = {}) {
        const {
            page = 1,
            limit = 10,
            type = null,
            category_id = null,
            is_active = null,
            search = null,
            sortBy = "p.created_at",
            sortDir = "DESC",
            price_min = null,
            price_max = null,
        } = options;
        const offset = (page - 1) * limit;

        const conditions = [];
        const values = [];
        let idx = 1;

        if (type) {
            conditions.push(`p.type = $${idx++}`);
            values.push(type);
        }
        if (category_id) {
            conditions.push(`p.category_id = $${idx++}`);
            values.push(category_id);
        }
        if (is_active !== null) {
            conditions.push(`p.is_active = $${idx++}`);
            values.push(is_active === "true" || is_active === true);
        }
        if (search) {
            conditions.push(
                `(p.name ILIKE $${idx} OR p.description ILIKE $${idx})`,
            );
            idx++;
            values.push(`%${search}%`);
        }
        if (price_min !== null) {
            conditions.push(`p.price >= $${idx++}`);
            values.push(price_min);
        }
        if (price_max !== null) {
            conditions.push(`p.price <= $${idx++}`);
            values.push(price_max);
        }

        const whereClause =
            conditions.length > 0 ? "WHERE " + conditions.join(" AND ") : "";

        const countResult = await pool.query(
            `SELECT COUNT(*) AS total FROM products p ${whereClause}`,
            values,
        );
        const totalItems = parseInt(countResult.rows[0].total);
        const totalPages = Math.ceil(totalItems / limit);

        const rows = await pool.query(
            `SELECT p.id, p.name, p.category_id, c.name AS category_name, p.type, p.price, p.description, p.is_active, p.created_at, p.updated_at 
             FROM products p
             LEFT JOIN categories c ON p.category_id = c.id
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

    async getProductById(id) {
        const result = await pool.query(
            `SELECT p.id, p.name, p.category_id, c.name AS category_name, p.type, p.price, p.description, p.is_active, p.created_at, p.updated_at 
             FROM products p
             LEFT JOIN categories c ON p.category_id = c.id
             WHERE p.id = $1`,
            [id],
        );
        if (result.rows.length === 0) {
            const error = new Error(ERROR_MESSAGES.PRODUCT_NOT_FOUND);
            error.status = 404;
            throw error;
        }
        return result.rows[0];
    }

    async getActiveProductById(id) {
        const product = await this.getProductById(id);
        if (!product.is_active) {
            const error = new Error(ERROR_MESSAGES.PRODUCT_NOT_ACTIVE);
            error.status = 400;
            throw error;
        }
        return product;
    }

    async updateProduct(id, productData) {
        await this.getProductById(id);
        const { name, category_id, type, price, description, is_active } =
            productData;

        if (category_id) {
            const category = await pool.query(
                "SELECT id FROM categories WHERE id = $1",
                [category_id],
            );
            if (category.rows.length === 0) {
                const error = new Error("Category tidak ditemukan");
                error.status = 404;
                throw error;
            }
        }

        const updates = [];
        const values = [];
        let idx = 1;

        if (name !== undefined) {
            updates.push(`name = $${idx++}`);
            values.push(toTitleCase(name));
        }
        if (category_id !== undefined) {
            updates.push(`category_id = $${idx++}`);
            values.push(category_id || null);
        }
        if (type !== undefined) {
            updates.push(`type = $${idx++}`);
            values.push(type);
        }
        if (price !== undefined) {
            updates.push(`price = $${idx++}`);
            values.push(price);
        }
        if (description !== undefined) {
            updates.push(`description = $${idx++}`);
            values.push(description);
        }
        if (is_active !== undefined) {
            updates.push(`is_active = $${idx++}`);
            values.push(is_active);
        }

        if (updates.length > 0) {
            values.push(id);
            await pool.query(
                `UPDATE products SET ${updates.join(", ")} WHERE id = $${idx}`,
                values,
            );
        }
        return this.getProductById(id);
    }

    async deleteProduct(id) {
        await this.getProductById(id);
        const transactions = await pool.query(
            "SELECT id FROM transactions WHERE product_id = $1 LIMIT 1",
            [id],
        );
        if (transactions.rows.length > 0) {
            const error = new Error(ERROR_MESSAGES.PRODUCT_HAS_TRANSACTIONS);
            error.status = 400;
            throw error;
        }
        await pool.query("DELETE FROM products WHERE id = $1", [id]);
        return true;
    }

    async getProductsByType(type) {
        const result = await pool.query(
            `SELECT id, name, type, price, description, is_active, created_at, updated_at 
             FROM products WHERE type = $1 AND is_active = TRUE ORDER BY price ASC`,
            [type],
        );
        return result.rows;
    }

    async toggleProductStatus(id) {
        const product = await this.getProductById(id);
        await pool.query("UPDATE products SET is_active = $1 WHERE id = $2", [
            !product.is_active,
            id,
        ]);
        return this.getProductById(id);
    }
}

module.exports = new ProductService();
