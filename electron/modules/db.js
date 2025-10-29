import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const Database = require('better-sqlite3')
import fs from 'node:fs'
import path from 'node:path'

export function createDb(dbPath) {
  const dir = path.dirname(dbPath)
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true })

  const db = new Database(dbPath)
  db.pragma('journal_mode = WAL')

  migrate(db)

  return {
    listAppointments: (dateStr) => {
      // dateStr: 'YYYY-MM-DD'
      const stmt = db.prepare(
        `SELECT a.*, c.name as customer_name, s.name as service_name, st.name as staff_name
         FROM appointments a
         LEFT JOIN customers c ON c.id = a.customer_id
         LEFT JOIN services s ON s.id = a.service_id
         LEFT JOIN staff st ON st.id = a.staff_id
         WHERE date(a.start_time) = date(?)
         ORDER BY a.start_time`
      )
      return stmt.all(dateStr)
    },
    createAppointment: ({ customer, service_id, staff_id, start_time, end_time, note }) => {
      const customerId = upsertCustomer(db, customer)
      const stmt = db.prepare(
        `INSERT INTO appointments (customer_id, service_id, staff_id, start_time, end_time, status, note)
         VALUES (?, ?, ?, ?, ?, 'booked', ?)`
      )
      const info = stmt.run(customerId, service_id, staff_id, start_time, end_time, note || null)
      return { id: info.lastInsertRowid, customer_id: customerId }
    },
    updateAppointment: (id, update) => {
      const fields = []
      const values = []
      for (const [k, v] of Object.entries(update)) {
        fields.push(`${k} = ?`)
        values.push(v)
      }
      if (!fields.length) return { updated: 0 }
      const stmt = db.prepare(`UPDATE appointments SET ${fields.join(', ')} WHERE id = ?`)
      const info = stmt.run(...values, id)
      return { updated: info.changes }
    },
    deleteAppointment: (id) => {
      const stmt = db.prepare('DELETE FROM appointments WHERE id = ?')
      const info = stmt.run(id)
      return { deleted: info.changes }
    },

    listServices: () => db.prepare('SELECT * FROM services ORDER BY name').all(),
    upsertService: ({ id, name, price, duration_minutes }) => {
      if (id) {
        const info = db.prepare('UPDATE services SET name=?, price=?, duration_minutes=? WHERE id=?').run(name, price, duration_minutes, id)
        return { id, updated: info.changes }
      }
      const info = db.prepare('INSERT INTO services (name, price, duration_minutes) VALUES (?, ?, ?)').run(name, price, duration_minutes)
      return { id: info.lastInsertRowid }
    },

    searchCustomers: (q) => {
      const like = `%${q || ''}%`
      return db.prepare('SELECT * FROM customers WHERE name LIKE ? OR phone LIKE ? ORDER BY name LIMIT 50').all(like, like)
    },
    upsertCustomer: (c) => ({ id: upsertCustomer(db, c) }),

    createInvoice: ({ items, appointment_id = null, payments = [], tax = 0, discount = 0, customer }) => {
      const customerId = customer ? upsertCustomer(db, customer) : null
      const tx = db.transaction(() => {
        const subtotal = items.reduce((s, it) => s + it.unit_price * it.quantity, 0)
        const total = Math.max(0, subtotal + tax - discount)

        const invInfo = db.prepare(
          `INSERT INTO invoices (appointment_id, customer_id, subtotal, tax, discount, total, created_at)
           VALUES (?, ?, ?, ?, ?, ?, datetime('now'))`
        ).run(appointment_id, customerId, subtotal, tax, discount, total)
        const invoice_id = invInfo.lastInsertRowid

        const addItem = db.prepare(
          `INSERT INTO invoice_items (invoice_id, description, quantity, unit_price, total_price)
           VALUES (?, ?, ?, ?, ?)`
        )
        for (const it of items) {
          addItem.run(invoice_id, it.description, it.quantity, it.unit_price, it.unit_price * it.quantity)
        }

        const addPayment = db.prepare(
          `INSERT INTO payments (invoice_id, method, amount, created_at)
           VALUES (?, ?, ?, datetime('now'))`
        )
        for (const p of payments) {
          addPayment.run(invoice_id, p.method, p.amount)
        }

        return getInvoice(db, invoice_id)
      })
      return tx()
    },
  }
}

function migrate(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS services (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      price REAL NOT NULL DEFAULT 0,
      duration_minutes INTEGER NOT NULL DEFAULT 30
    );

    CREATE TABLE IF NOT EXISTS customers (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      phone TEXT
    );

    CREATE TABLE IF NOT EXISTS staff (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS appointments (
      id INTEGER PRIMARY KEY,
      customer_id INTEGER NOT NULL,
      service_id INTEGER,
      staff_id INTEGER,
      start_time TEXT NOT NULL,
      end_time TEXT,
      status TEXT NOT NULL DEFAULT 'booked',
      note TEXT,
      FOREIGN KEY(customer_id) REFERENCES customers(id),
      FOREIGN KEY(service_id) REFERENCES services(id),
      FOREIGN KEY(staff_id) REFERENCES staff(id)
    );

    CREATE TABLE IF NOT EXISTS invoices (
      id INTEGER PRIMARY KEY,
      appointment_id INTEGER,
      customer_id INTEGER,
      subtotal REAL NOT NULL,
      tax REAL NOT NULL DEFAULT 0,
      discount REAL NOT NULL DEFAULT 0,
      total REAL NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY(appointment_id) REFERENCES appointments(id),
      FOREIGN KEY(customer_id) REFERENCES customers(id)
    );

    CREATE TABLE IF NOT EXISTS invoice_items (
      id INTEGER PRIMARY KEY,
      invoice_id INTEGER NOT NULL,
      description TEXT NOT NULL,
      quantity REAL NOT NULL,
      unit_price REAL NOT NULL,
      total_price REAL NOT NULL,
      FOREIGN KEY(invoice_id) REFERENCES invoices(id)
    );

    CREATE TABLE IF NOT EXISTS payments (
      id INTEGER PRIMARY KEY,
      invoice_id INTEGER NOT NULL,
      method TEXT NOT NULL,
      amount REAL NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY(invoice_id) REFERENCES invoices(id)
    );

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT
    );
  `)
}

function upsertCustomer(db, c) {
  if (!c) return null
  if (c.id) {
    db.prepare('UPDATE customers SET name=?, phone=? WHERE id=?').run(c.name, c.phone || null, c.id)
    return c.id
  } else {
    const existing = db.prepare('SELECT id FROM customers WHERE phone = ?').get(c.phone || '')
    if (existing?.id) {
      db.prepare('UPDATE customers SET name=? WHERE id=?').run(c.name, existing.id)
      return existing.id
    }
    const info = db.prepare('INSERT INTO customers (name, phone) VALUES (?, ?)').run(c.name, c.phone || null)
    return info.lastInsertRowid
  }
}

function getInvoice(db, id) {
  const inv = db.prepare('SELECT * FROM invoices WHERE id = ?').get(id)
  const items = db.prepare('SELECT * FROM invoice_items WHERE invoice_id = ?').all(id)
  const payments = db.prepare('SELECT * FROM payments WHERE invoice_id = ?').all(id)
  const customer = inv.customer_id ? db.prepare('SELECT * FROM customers WHERE id = ?').get(inv.customer_id) : null
  return { ...inv, items, payments, customer }
}
