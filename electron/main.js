import { app, BrowserWindow, ipcMain } from 'electron'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import isDev from 'electron-is-dev'
import { createDb } from './modules/db.js'
import { createPrinter } from './modules/printer.js'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

let mainWindow = null
let db = null
let printer = null

async function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      preload: path.join(__dirname, 'preload.js'),
    },
  })

  const url = isDev
    ? 'http://localhost:5173'
    : path.join(__dirname, '..', 'dist', 'index.html')

  if (isDev) {
    await mainWindow.loadURL(url)
    mainWindow.webContents.openDevTools({ mode: 'detach' })
  } else {
    await mainWindow.loadFile(url)
  }
}

app.whenReady().then(async () => {
  // Initialize DB in userData path for persistence
  const dbPath = path.join(app.getPath('userData'), 'salon.db')
  db = createDb(dbPath)
  printer = createPrinter()

  registerIpcHandlers()
  await createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

function registerIpcHandlers() {
  // Appointments
  ipcMain.handle('appointments:list', (_event, { date }) => {
    return db.listAppointments(date)
  })
  ipcMain.handle('appointments:create', (_event, payload) => {
    return db.createAppointment(payload)
  })
  ipcMain.handle('appointments:update', (_event, { id, update }) => {
    return db.updateAppointment(id, update)
  })
  ipcMain.handle('appointments:delete', (_event, { id }) => {
    return db.deleteAppointment(id)
  })

  // Services
  ipcMain.handle('services:list', () => db.listServices())
  ipcMain.handle('services:upsert', (_event, service) => db.upsertService(service))

  // Customers
  ipcMain.handle('customers:search', (_event, q) => db.searchCustomers(q))
  ipcMain.handle('customers:upsert', (_event, c) => db.upsertCustomer(c))

  // Invoices and checkout
  ipcMain.handle('invoices:create', async (_event, payload) => {
    const invoice = db.createInvoice(payload)
    // Print receipt if requested
    if (payload.print) {
      try {
        await printer.printInvoice(invoice, payload.printerOptions || {})
      } catch (err) {
        return { ...invoice, printError: err?.message || String(err) }
      }
    }
    return invoice
  })

  // Printer utilities
  ipcMain.handle('printer:list', () => printer.listPrinters())
  ipcMain.handle('printer:printInvoice', (_event, data) => printer.printInvoice(data.invoice, data.options || {}))
  ipcMain.handle('printer:openDrawer', (_event, opts) => printer.openDrawer(opts || {}))
}
