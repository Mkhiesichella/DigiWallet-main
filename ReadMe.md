# 💳 DigiWallet

Panduan instalasi dan menjalankan aplikasi DigiWallet secara lokal.

---

## 🗂️ Prasyarat

Pastikan kamu sudah menginstall:

- [Node.js](https://nodejs.org/) (v22 atau lebih baru)
- MySQL / MariaDB / PostgreSQL
- npm

---

## 🚀 Langkah Instalasi

### 1. 🛢️ Setup Database

1. Buka aplikasi MySQL/PostgreSQL (misalnya **phpMyAdmin**, **MySQL Workbench**, atau **HeidiSQL**)
2. Buat database baru bernama **`DigiWallet`**
3. Buka file berikut:
    ```
    /Backend/database/DigiWallet.sql
    ```
4. Copy seluruh isinya, lalu **paste dan jalankan** di SQL editor kamu

---

### 2. ⚙️ Konfigurasi Environment

1. Masuk ke folder `/Backend`
2. Duplikat file `.env.example`, lalu rename menjadi **`.env`**
3. Buka file `.env` dan sesuaikan variabel berikut:

    ```env
    DB_USER=nama_user_mysql_kamu
    DB_PASSWORD=password_mysql_kamu
    ```

---

### 3. 🖥️ Menjalankan Backend

Buka **Command Prompt** atau **Terminal**, arahkan ke folder `/Backend`, lalu jalankan:

```bash
npm install
npm run dev
```

> Server backend akan berjalan secara lokal (default: `http://localhost:3000`)

---

### 4. 🌐 Menjalankan Frontend

Buka **Command Prompt** atau **Terminal** baru, arahkan ke folder `/Frontend`, lalu jalankan:

```bash
npm install
npm run dev
```

> Aplikasi frontend akan dapat diakses di browser (default: `http://localhost:5173`)

---

## 📁 Struktur Folder

```
DigiWallet/
├── Backend/
│   ├── database/
│   │   └── DigiWallet.sql
│   ├── .env.example
│   └── ...
└── Frontend/
    └── ...
```

---

## ❗ Catatan

- Pastikan MySQL sudah berjalan sebelum menjalankan backend
- Backend dan Frontend harus dijalankan **secara bersamaan** di terminal yang berbeda
- Jika terjadi error koneksi database, periksa kembali nilai `DB_USER` dan `DB_PASSWORD` di file `.env`
