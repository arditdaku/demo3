const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("api", {
  // Appointments
  listAppointments: (date) => ipcRenderer.invoke("appointments:list", { date }),
  createAppointment: (payload) =>
    ipcRenderer.invoke("appointments:create", payload),
  updateAppointment: (id, update) =>
    ipcRenderer.invoke("appointments:update", { id, update }),
  deleteAppointment: (id) => ipcRenderer.invoke("appointments:delete", { id }),

  // Services
  listServices: () => ipcRenderer.invoke("services:list"),
  upsertService: (service) => ipcRenderer.invoke("services:upsert", service),

  // Customers
  searchCustomers: (q) => ipcRenderer.invoke("customers:search", q),
  upsertCustomer: (c) => ipcRenderer.invoke("customers:upsert", c),

  // Invoices / Checkout
  createInvoice: (payload) => ipcRenderer.invoke("invoices:create", payload),

  // Printer
  listPrinters: () => ipcRenderer.invoke("printer:list"),
  printInvoice: (invoice, options) =>
    ipcRenderer.invoke("printer:printInvoice", { invoice, options }),
  openDrawer: (opts) => ipcRenderer.invoke("printer:openDrawer", opts),
});
