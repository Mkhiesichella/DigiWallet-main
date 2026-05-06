/**
 * Category Service
 * Business logic untuk operasi kategori produk
 */

const { pool } = require("../database/config");
const { ERROR_MESSAGES } = require("../utils/respons");
const { toTitleCase } = require("../utils/capitalize");

class CategoryService {
    async createCategory(categoryData) {
        const { name, parent_id, description, is_active = true } = categoryData;
        const fixedName = toTitleCase(name);

        let duplicateQuery = "SELECT id FROM categories WHERE name = $1";
        let duplicateParams = [fixedName];
        if (parent_id) {
            duplicateQuery += " AND parent_id = $2";
            duplicateParams.push(parent_id);
        } else {
            duplicateQuery += " AND parent_id IS NULL";
        }
        const dupes = await pool.query(duplicateQuery, duplicateParams);
        if (dupes.rows.length > 0) {
            const error = new Error("Kategori sudah ada.");
            error.status = 409;
            throw error;
        }

        if (parent_id) {
            const parent = await pool.query(
                "SELECT id FROM categories WHERE id = $1",
                [parent_id],
            );
            if (parent.rows.length === 0) {
                const error = new Error("Parent category tidak ditemukan");
                error.status = 404;
                throw error;
            }
        }

        const result = await pool.query(
            `INSERT INTO categories (name, parent_id, description, is_active) 
             VALUES ($1, $2, $3, $4) RETURNING id`,
            [fixedName, parent_id || null, description || null, is_active],
        );
        return this.getCategoryById(result.rows[0].id);
    }

    async getCategories(options = {}) {
        const {
            parent_id = null,
            is_active = null,
            flat = false,
            search = "",
            sortBy = "c.name",
            sortDir = "ASC",
            description = null,
        } = options;
        let query = `
            SELECT c.id, c.name, c.parent_id, p.name AS parent_name,
                   c.description, c.is_active, c.created_at, c.updated_at
            FROM categories c
            LEFT JOIN categories p ON c.parent_id = p.id
            WHERE 1=1
        `;
        const values = [];
        let idx = 1;

        if (parent_id !== null) {
            if (parent_id === "null" || parent_id === 0) {
                query += " AND c.parent_id IS NULL";
            } else {
                query += ` AND c.parent_id = $${idx++}`;
                values.push(parent_id);
            }
        }
        if (is_active !== null) {
            query += ` AND c.is_active = $${idx++}`;
            values.push(is_active === "true" || is_active === true);
        }
        if (search) {
            query += ` AND c.name ILIKE $${idx++}`;
            values.push(`%${search}%`);
        }
        if (description) {
            query += ` AND c.description ILIKE $${idx++}`;
            values.push(`%${description}%`);
        }
        query += ` ORDER BY ${sortBy} ${sortDir}`;

        const result = await pool.query(query, values);
        if (flat) return result.rows;
        return this.buildCategoryTree(result.rows);
    }

    buildCategoryTree(categories) {
        const categoryMap = new Map();
        const roots = [];
        categories.forEach((cat) =>
            categoryMap.set(cat.id, { ...cat, children: [] }),
        );
        categories.forEach((cat) => {
            const category = categoryMap.get(cat.id);
            if (cat.parent_id === null) {
                roots.push(category);
            } else {
                const parent = categoryMap.get(cat.parent_id);
                if (parent) parent.children.push(category);
            }
        });
        return roots;
    }

    async getCategoryById(id) {
        const result = await pool.query(
            `SELECT c.id, c.name, c.parent_id, p.name AS parent_name,
                    c.description, c.is_active, c.created_at, c.updated_at
             FROM categories c
             LEFT JOIN categories p ON c.parent_id = p.id
             WHERE c.id = $1`,
            [id],
        );
        if (result.rows.length === 0) {
            const error = new Error("Category tidak ditemukan");
            error.status = 404;
            throw error;
        }
        return result.rows[0];
    }

    async getCategoryWithProducts(id) {
        const category = await this.getCategoryById(id);
        const products = await pool.query(
            `SELECT id, name, type, price, description, is_active 
             FROM products WHERE category_id = $1 AND is_active = TRUE ORDER BY price ASC`,
            [id],
        );
        return {
            ...category,
            products: products.rows,
            total_products: products.rows.length,
        };
    }

    async getSubcategories(parentId) {
        const result = await pool.query(
            `SELECT id, name, parent_id, description, is_active, created_at 
             FROM categories WHERE parent_id = $1 ORDER BY name`,
            [parentId],
        );
        return result.rows;
    }

    async updateCategory(id, categoryData) {
        await this.getCategoryById(id);
        const { name, parent_id, description, is_active } = categoryData;

        if (parent_id && parseInt(parent_id) === parseInt(id)) {
            const error = new Error(
                "Category tidak bisa menjadi parent dari dirinya sendiri",
            );
            error.status = 400;
            throw error;
        }

        if (parent_id) {
            const parent = await pool.query(
                "SELECT id FROM categories WHERE id = $1",
                [parent_id],
            );
            if (parent.rows.length === 0) {
                const error = new Error("Parent category tidak ditemukan");
                error.status = 404;
                throw error;
            }
            const isCircular = await this.checkCircularReference(id, parent_id);
            if (isCircular) {
                const error = new Error("Circular reference terdeteksi");
                error.status = 400;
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
        if (parent_id !== undefined) {
            updates.push(`parent_id = $${idx++}`);
            values.push(parent_id || null);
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
                `UPDATE categories SET ${updates.join(", ")} WHERE id = $${idx}`,
                values,
            );
        }
        return this.getCategoryById(id);
    }

    async checkCircularReference(categoryId, newParentId) {
        let currentId = newParentId;
        const visited = new Set();
        while (currentId) {
            if (visited.has(currentId) || currentId === categoryId) return true;
            visited.add(currentId);
            const rows = await pool.query(
                "SELECT parent_id FROM categories WHERE id = $1",
                [currentId],
            );
            currentId = rows.rows.length > 0 ? rows.rows[0].parent_id : null;
        }
        return false;
    }

    async deleteCategory(id) {
        await this.getCategoryById(id);

        const products = await pool.query(
            "SELECT id FROM products WHERE category_id = $1 LIMIT 1",
            [id],
        );
        if (products.rows.length > 0) {
            const error = new Error(
                "Category tidak dapat dihapus karena masih memiliki produk",
            );
            error.status = 400;
            throw error;
        }

        const children = await pool.query(
            "SELECT id FROM categories WHERE parent_id = $1 LIMIT 1",
            [id],
        );
        if (children.rows.length > 0) {
            const error = new Error(
                "Category tidak dapat dihapus karena masih memiliki sub-category",
            );
            error.status = 400;
            throw error;
        }

        await pool.query("DELETE FROM categories WHERE id = $1", [id]);
        return true;
    }

    async toggleCategoryStatus(id) {
        const category = await this.getCategoryById(id);
        await pool.query("UPDATE categories SET is_active = $1 WHERE id = $2", [
            !category.is_active,
            id,
        ]);
        return this.getCategoryById(id);
    }

    async getCategoryPath(id) {
        const path = [];
        let currentId = id;
        while (currentId) {
            const rows = await pool.query(
                "SELECT id, name, parent_id FROM categories WHERE id = $1",
                [currentId],
            );
            if (rows.rows.length === 0) break;
            path.unshift({ id: rows.rows[0].id, name: rows.rows[0].name });
            currentId = rows.rows[0].parent_id;
        }
        return path;
    }
}

module.exports = new CategoryService();
