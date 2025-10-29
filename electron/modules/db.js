const fs = require("node:fs");
const path = require("node:path");

function createDb(dbPath) {
  const dir = path.dirname(dbPath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  const jsonPath = dbPath.replace(/\.db$/i, ".json");

  const state = load(jsonPath) || seed();

  function save() {
    try {
      fs.writeFileSync(jsonPath, JSON.stringify(state, null, 2));
    } catch {}
  }

  function nextId(coll) {
    return (state._seq[coll] = (state._seq[coll] || 0) + 1);
  }

  function findById(arr, id) {
    return arr.find((x) => Number(x.id) === Number(id));
  }

  function upsertCustomerLocal(c) {
    if (!c) return null;
    if (c.id) {
      const existing = findById(state.customers, c.id);
      if (existing)
        Object.assign(existing, { name: c.name, phone: c.phone || null });
      save();
      return c.id;
    }
    if (c.phone) {
      const match = state.customers.find((x) => x.phone === c.phone);
      if (match) {
        match.name = c.name;
        save();
        return match.id;
      }
    }
    const id = nextId("customers");
    state.customers.push({ id, name: c.name, phone: c.phone || null });
    save();
    return id;
  }

  function getInvoiceLocal(id) {
    const inv = findById(state.invoices, id);
    const items = state.invoice_items.filter((x) => x.invoice_id === id);
    const payments = state.payments.filter((x) => x.invoice_id === id);
    const customer = inv.customer_id
      ? findById(state.customers, inv.customer_id)
      : null;
    return { ...inv, items, payments, customer };
  }

  return {
    listAppointments: (dateStr) => {
      const day = new Date(dateStr);
      const dStr = day.toISOString().slice(0, 10);
      return state.appointments
        .filter((a) => (a.start_time || "").slice(0, 10) === dStr)
        .map((a) => ({
          ...a,
          customer_name: findById(state.customers, a.customer_id)?.name,
          service_name: findById(state.services, a.service_id)?.name,
          staff_name: findById(state.staff, a.staff_id)?.name,
        }))
        .sort((a, b) => new Date(a.start_time) - new Date(b.start_time));
    },
    createAppointment: ({
      customer,
      service_id,
      staff_id,
      start_time,
      end_time,
      note,
    }) => {
      const customer_id = upsertCustomerLocal(customer);
      const id = nextId("appointments");
      state.appointments.push({
        id,
        customer_id,
        service_id,
        staff_id,
        start_time,
        end_time,
        status: "booked",
        note: note || null,
      });
      save();
      return { id, customer_id };
    },
    updateAppointment: (id, update) => {
      const a = findById(state.appointments, id);
      if (!a) return { updated: 0 };
      Object.assign(a, update);
      save();
      return { updated: 1 };
    },
    deleteAppointment: (id) => {
      const before = state.appointments.length;
      state.appointments = state.appointments.filter((x) => x.id !== id);
      save();
      return { deleted: before - state.appointments.length };
    },

    listServices: () =>
      state.services.slice().sort((a, b) => a.name.localeCompare(b.name)),
    upsertService: ({ id, name, price, duration_minutes }) => {
      if (id) {
        const s = findById(state.services, id);
        if (s) Object.assign(s, { name, price, duration_minutes });
        save();
        return { id, updated: s ? 1 : 0 };
      }
      const newId = nextId("services");
      state.services.push({ id: newId, name, price, duration_minutes });
      save();
      return { id: newId };
    },

    searchCustomers: (q) => {
      const s = (q || "").toLowerCase();
      return state.customers
        .filter(
          (c) =>
            (c.name || "").toLowerCase().includes(s) ||
            (c.phone || "").toLowerCase().includes(s)
        )
        .slice(0, 50);
    },
    upsertCustomer: (c) => ({ id: upsertCustomerLocal(c) }),

    createInvoice: ({
      items,
      appointment_id = null,
      payments = [],
      tax = 0,
      discount = 0,
      customer,
    }) => {
      const customer_id = customer ? upsertCustomerLocal(customer) : null;
      const subtotal = items.reduce(
        (s, it) => s + it.unit_price * it.quantity,
        0
      );
      const total = Math.max(
        0,
        subtotal + Number(tax || 0) - Number(discount || 0)
      );
      const id = nextId("invoices");
      const created_at = new Date().toISOString();
      state.invoices.push({
        id,
        appointment_id,
        customer_id,
        subtotal,
        tax: Number(tax || 0),
        discount: Number(discount || 0),
        total,
        created_at,
      });
      for (const it of items) {
        state.invoice_items.push({
          id: nextId("invoice_items"),
          invoice_id: id,
          description: it.description,
          quantity: it.quantity,
          unit_price: it.unit_price,
          total_price: it.unit_price * it.quantity,
        });
      }
      for (const p of payments) {
        state.payments.push({
          id: nextId("payments"),
          invoice_id: id,
          method: p.method,
          amount: p.amount,
          created_at,
        });
      }
      save();
      return getInvoiceLocal(id);
    },
  };
}

function load(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

function seed() {
  return {
    _seq: {
      services: 3,
      customers: 0,
      staff: 0,
      appointments: 0,
      invoices: 0,
      invoice_items: 0,
      payments: 0,
    },
    services: [
      { id: 1, name: "Haircut", price: 15, duration_minutes: 30 },
      { id: 2, name: "Hair Color", price: 35, duration_minutes: 60 },
      { id: 3, name: "Blow Dry", price: 10, duration_minutes: 20 },
    ],
    customers: [],
    staff: [],
    appointments: [],
    invoices: [],
    invoice_items: [],
    payments: [],
  };
}

module.exports = { createDb };
