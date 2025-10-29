import { useCallback, useEffect, useMemo, useState } from "react";
import "./App.css";

function App() {
  const [tab, setTab] = useState("appointments");
  return (
    <div className="container">
      <header className="header">
        <h1>Salon POS</h1>
        <nav className="tabs">
          <button
            className={tab === "appointments" ? "active" : ""}
            onClick={() => setTab("appointments")}
          >
            Appointments
          </button>
          <button
            className={tab === "checkout" ? "active" : ""}
            onClick={() => setTab("checkout")}
          >
            Checkout
          </button>
          <button
            className={tab === "settings" ? "active" : ""}
            onClick={() => setTab("settings")}
          >
            Settings
          </button>
        </nav>
      </header>
      <main>
        {tab === "appointments" && <Appointments />}
        {tab === "checkout" && <Checkout />}
        {tab === "settings" && <Settings />}
      </main>
    </div>
  );
}

function Appointments() {
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [services, setServices] = useState([]);
  const [_staff, _setStaff] = useState([]); // future: load from API
  const [items, setItems] = useState([]);
  const [form, setForm] = useState({
    name: "",
    phone: "",
    service_id: "",
    staff_id: "",
    start_time: "",
    note: "",
  });
  const [loading, setLoading] = useState(false);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const list = await window.api.listAppointments(date);
      setItems(list);
    } finally {
      setLoading(false);
    }
  }, [date]);

  useEffect(() => {
    refresh();
    window.api.listServices().then(setServices);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  async function createAppointment(e) {
    e.preventDefault();
    if (!form.name || !form.service_id || !form.start_time)
      return alert("Name, service and start time are required");
    const start = new Date(`${date}T${form.start_time}`);
    const selected = services.find(
      (s) => String(s.id) === String(form.service_id)
    );
    const end = new Date(
      start.getTime() + (selected?.duration_minutes || 30) * 60 * 1000
    );
    await window.api.createAppointment({
      customer: { name: form.name, phone: form.phone },
      service_id: Number(form.service_id),
      staff_id: form.staff_id ? Number(form.staff_id) : null,
      start_time: start.toISOString(),
      end_time: end.toISOString(),
      note: form.note || null,
    });
    setForm({
      name: "",
      phone: "",
      service_id: "",
      staff_id: "",
      start_time: "",
      note: "",
    });
    await refresh();
  }

  return (
    <div className="panel">
      <h2>Appointments for {date}</h2>
      <div className="row">
        <input
          type="date"
          value={date}
          onChange={(e) => setDate(e.target.value)}
        />
        <button onClick={refresh} disabled={loading}>
          Refresh
        </button>
      </div>

      <div className="split">
        <div>
          <h3>New appointment</h3>
          <form onSubmit={createAppointment} className="form">
            <label>
              Name
              <input
                value={form.name}
                onChange={(e) =>
                  setForm((f) => ({ ...f, name: e.target.value }))
                }
              />
            </label>
            <label>
              Phone
              <input
                value={form.phone}
                onChange={(e) =>
                  setForm((f) => ({ ...f, phone: e.target.value }))
                }
              />
            </label>
            <label>
              Service
              <select
                value={form.service_id}
                onChange={(e) =>
                  setForm((f) => ({ ...f, service_id: e.target.value }))
                }
              >
                <option value="">Select service</option>
                {services.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} — {currency(s.price)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Start time
              <input
                type="time"
                value={form.start_time}
                onChange={(e) =>
                  setForm((f) => ({ ...f, start_time: e.target.value }))
                }
              />
            </label>
            <label>
              Note
              <textarea
                value={form.note}
                onChange={(e) =>
                  setForm((f) => ({ ...f, note: e.target.value }))
                }
              />
            </label>
            <button type="submit">Create</button>
          </form>
          {services.length === 0 && (
            <p>No services yet. Add one in Settings.</p>
          )}
        </div>
        <div>
          <h3>Booked</h3>
          <ul className="list">
            {items.map((a) => (
              <li key={a.id} className="list-item">
                <div>
                  <b>{timeFmt(a.start_time)}</b> — {a.customer_name || ""}
                </div>
                <div>
                  {a.service_name || ""}
                  {a.staff_name ? ` (${a.staff_name})` : ""}
                </div>
              </li>
            ))}
            {!items.length && <li>No appointments</li>}
          </ul>
        </div>
      </div>
    </div>
  );
}

function Checkout() {
  const [services, setServices] = useState([]);
  const [customer, setCustomer] = useState({ name: "", phone: "" });
  const [items, setItems] = useState([]);
  const [discount, setDiscount] = useState(0);
  const [tax, setTax] = useState(0);
  const [printerName, setPrinterName] = useState(
    localStorage.getItem("printerName") || ""
  );
  const [printerHost, setPrinterHost] = useState(
    localStorage.getItem("printerHost") || ""
  );
  const [printers, setPrinters] = useState([]);

  useEffect(() => {
    window.api.listServices().then(setServices);
    window.api.listPrinters().then(setPrinters);
  }, []);

  function addService(id) {
    const s = services.find((x) => String(x.id) === String(id));
    if (!s) return;
    setItems((prev) => [
      ...prev,
      { description: s.name, quantity: 1, unit_price: s.price },
    ]);
  }

  function addCustom() {
    setItems((prev) => [
      ...prev,
      { description: "Custom item", quantity: 1, unit_price: 0 },
    ]);
  }

  const totals = useMemo(() => {
    const subtotal = items.reduce(
      (sum, it) => sum + it.quantity * it.unit_price,
      0
    );
    const total = Math.max(
      0,
      subtotal + Number(tax || 0) - Number(discount || 0)
    );
    return { subtotal, total };
  }, [items, discount, tax]);

  async function finalize(print = true) {
    if (!items.length) return alert("Add at least one item to checkout");

    try {
      const invoice = await window.api.createInvoice({
        items,
        tax: Number(tax || 0),
        discount: Number(discount || 0),
        payments: [{ method: "cash", amount: totals.total }],
        customer,
        print,
        printerOptions: { printerName, pageSize: "80mm" },
      });
      if (invoice?.printError)
        alert("Invoice created, but printer error: " + invoice.printError);
      else if (print) alert("Invoice printed successfully!");

      // reset
      setItems([]);
      setDiscount(0);
      setTax(0);
      setCustomer({ name: "", phone: "" });
    } catch (e) {
      alert("Error creating invoice: " + (e?.message || e));
    }
  }

  async function openDrawer() {
    if (!printerHost)
      return alert("Set printer host in Settings to open cash drawer");
    try {
      await window.api.openDrawer({ host: printerHost });
      alert("Cash drawer opened successfully!");
    } catch (e) {
      const errorMsg = e?.message || String(e);
      alert(
        "Failed to open cash drawer: " +
          errorMsg +
          "\n\nPlease check:\n- Printer IP address is correct\n- Printer is turned on and connected to network\n- Port 9100 is accessible"
      );
    }
  }

  return (
    <div className="panel">
      <h2>Checkout</h2>
      <div className="split">
        <div>
          <h3>Items</h3>
          <div className="row">
            <select
              onChange={(e) => addService(e.target.value)}
              defaultValue=""
            >
              <option value="">Add service…</option>
              {services.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} — {currency(s.price)}
                </option>
              ))}
            </select>
            <button onClick={addCustom}>+ Custom</button>
          </div>
          <ul className="list">
            {items.map((it, idx) => (
              <li key={idx} className="list-item">
                <input
                  className="sm"
                  value={it.description}
                  onChange={(e) =>
                    setItems(edit(items, idx, { description: e.target.value }))
                  }
                />
                <input
                  className="sm"
                  type="number"
                  min="0"
                  step="1"
                  value={it.quantity}
                  onChange={(e) =>
                    setItems(
                      edit(items, idx, { quantity: Number(e.target.value) })
                    )
                  }
                />
                <input
                  className="sm"
                  type="number"
                  min="0"
                  step="0.01"
                  value={it.unit_price}
                  onChange={(e) =>
                    setItems(
                      edit(items, idx, { unit_price: Number(e.target.value) })
                    )
                  }
                />
                <span>{currency(it.quantity * it.unit_price)}</span>
                <button onClick={() => setItems(remove(items, idx))}>×</button>
              </li>
            ))}
            {!items.length && <li>No items yet</li>}
          </ul>

          <div className="row">
            <label>
              Discount{" "}
              <input
                type="number"
                step="0.01"
                value={discount}
                onChange={(e) => setDiscount(e.target.value)}
              />
            </label>
            <label>
              Tax{" "}
              <input
                type="number"
                step="0.01"
                value={tax}
                onChange={(e) => setTax(e.target.value)}
              />
            </label>
          </div>
        </div>
        <div>
          <h3>Customer</h3>
          <label>
            Name
            <input
              value={customer.name}
              onChange={(e) =>
                setCustomer({ ...customer, name: e.target.value })
              }
            />
          </label>
          <label>
            Phone
            <input
              value={customer.phone}
              onChange={(e) =>
                setCustomer({ ...customer, phone: e.target.value })
              }
            />
          </label>

          <h3>Totals</h3>
          <div className="totals">
            <div>
              <span>Subtotal</span>
              <span>{currency(totals.subtotal)}</span>
            </div>
            <div>
              <span>Total</span>
              <strong>{currency(totals.total)}</strong>
            </div>
          </div>

          <h3>Printer</h3>
          <label>
            Printer
            <select
              value={printerName}
              onChange={(e) => {
                setPrinterName(e.target.value);
                localStorage.setItem("printerName", e.target.value);
              }}
            >
              <option value="">System default</option>
              {printers.map((p) => (
                <option key={p.name} value={p.name}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Cash Drawer (printer IP)
            <input
              value={printerHost}
              onChange={(e) => {
                setPrinterHost(e.target.value);
                localStorage.setItem("printerHost", e.target.value);
              }}
              placeholder="e.g. 192.168.1.50"
            />
          </label>

          <div className="row">
            <button onClick={() => finalize(true)} disabled={!items.length}>
              Print & Charge
            </button>
            <button onClick={openDrawer}>Open Drawer</button>
          </div>
        </div>
      </div>
    </div>
  );
}

function Settings() {
  const [services, setServices] = useState([]);
  const [form, setForm] = useState({
    name: "",
    price: 0,
    duration_minutes: 30,
  });

  useEffect(() => {
    window.api.listServices().then(setServices);
  }, []);

  async function addService(e) {
    e.preventDefault();
    await window.api.upsertService({
      ...form,
      price: Number(form.price),
      duration_minutes: Number(form.duration_minutes),
    });
    setForm({ name: "", price: 0, duration_minutes: 30 });
    setServices(await window.api.listServices());
  }

  return (
    <div className="panel">
      <h2>Settings</h2>
      <h3>Services</h3>
      <form onSubmit={addService} className="form">
        <label>
          Name
          <input
            value={form.name}
            onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
          />
        </label>
        <label>
          Price
          <input
            type="number"
            step="0.01"
            value={form.price}
            onChange={(e) => setForm((f) => ({ ...f, price: e.target.value }))}
          />
        </label>
        <label>
          Duration (min)
          <input
            type="number"
            step="5"
            value={form.duration_minutes}
            onChange={(e) =>
              setForm((f) => ({ ...f, duration_minutes: e.target.value }))
            }
          />
        </label>
        <button type="submit">Add</button>
      </form>
      <ul className="list">
        {services.map((s) => (
          <li key={s.id} className="list-item">
            {s.name} — {currency(s.price)} ({s.duration_minutes}m)
          </li>
        ))}
        {!services.length && <li>No services</li>}
      </ul>
    </div>
  );
}

function currency(n) {
  const val = typeof n === "number" ? n : parseFloat(n || 0);
  return new Intl.NumberFormat(undefined, {
    style: "currency",
    currency: "EUR",
  }).format(val);
}

function timeFmt(iso) {
  const d = new Date(iso);
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  return `${hh}:${mm}`;
}

function edit(list, idx, patch) {
  const copy = list.slice();
  copy[idx] = { ...copy[idx], ...patch };
  return copy;
}
function remove(list, idx) {
  return list.filter((_, i) => i !== idx);
}

export default App;
