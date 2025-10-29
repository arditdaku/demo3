const { BrowserWindow } = require("electron");
const net = require("node:net");
const { PosPrinter } = require("electron-pos-printer");

function createPrinter() {
  return {
    async listPrinters() {
      const win = BrowserWindow.getAllWindows()[0];
      if (!win) return [];
      return win.webContents.getPrintersAsync();
    },

    async printInvoice(invoice, options = {}) {
      if (!invoice) {
        throw new Error("Invoice is required");
      }

      const header = options.header || "Salon POS";
      const printerName = options.printerName;
      const pageSize = options.pageSize || "80mm";
      const preview = !!options.preview;

      const lines = [];
      lines.push({
        type: "text",
        value: header,
        style: { textAlign: "center", fontWeight: "700", fontSize: "20px" },
      });
      lines.push({
        type: "text",
        value: new Date(invoice.created_at).toLocaleString(),
        style: { textAlign: "center", fontSize: "10px" },
      });
      if (invoice.customer?.name) {
        lines.push({
          type: "text",
          value: `Customer: ${invoice.customer.name}`,
          style: { fontSize: "12px" },
        });
      }
      lines.push({
        type: "text",
        value: "-------------------------------",
        style: { textAlign: "center" },
      });

      if (invoice.items && Array.isArray(invoice.items)) {
        for (const it of invoice.items) {
          const left = `${it.quantity} x ${it.description}`;
          const right = currency(it.total_price);
          lines.push({
            type: "text",
            value: row(left, right),
            style: { fontSize: "12px" },
          });
        }
      }

      lines.push({
        type: "text",
        value: "-------------------------------",
        style: { textAlign: "center" },
      });
      lines.push({
        type: "text",
        value: row("Subtotal", currency(invoice.subtotal)),
        style: { fontWeight: "600" },
      });
      if (invoice.tax)
        lines.push({ type: "text", value: row("Tax", currency(invoice.tax)) });
      if (invoice.discount)
        lines.push({
          type: "text",
          value: row("Discount", `-${currency(invoice.discount)}`),
        });
      lines.push({
        type: "text",
        value: row("Total", currency(invoice.total)),
        style: { fontWeight: "700", fontSize: "16px" },
      });

      if (
        invoice.payments &&
        Array.isArray(invoice.payments) &&
        invoice.payments.length
      ) {
        lines.push({
          type: "text",
          value: "-------------------------------",
          style: { textAlign: "center" },
        });
        for (const p of invoice.payments) {
          lines.push({
            type: "text",
            value: row(`Paid (${p.method})`, currency(p.amount)),
          });
        }
      }

      lines.push({
        type: "text",
        value: "Thank you!",
        style: { textAlign: "center", margin: "10px 0 0 0" },
      });

      return PosPrinter.print(lines, {
        preview,
        printerName,
        pageSize,
        silent: !preview,
        margin: "0 0 0 0",
      });
    },

    async openDrawer({
      host,
      port = 9100,
      pin = 0,
      t1 = 0x19,
      t2 = 0xfa,
    } = {}) {
      // For network-enabled ESC/POS printers (e.g., Epson TM-T20III)
      // ESC p m t1 t2 -> 0x1B 0x70 <pin> <t1> <t2>
      if (!host) {
        throw new Error("Open drawer requires a network printer host (IP)");
      }
      const payload = Buffer.from([
        0x1b,
        0x70,
        Number(pin) ? 0x01 : 0x00,
        t1 & 0xff,
        t2 & 0xff,
      ]);
      await new Promise((resolve, reject) => {
        const socket = new net.Socket();
        socket.setTimeout(5000);

        socket.on("error", (err) => {
          socket.destroy();
          reject(new Error(`Printer connection error: ${err.message}`));
        });

        socket.on("timeout", () => {
          socket.destroy();
          reject(new Error("Printer connection timeout"));
        });

        socket.on("close", () => {
          resolve();
        });

        socket.connect(port, host, () => {
          socket.write(payload, (err) => {
            if (err) {
              socket.destroy();
              reject(new Error(`Failed to send command: ${err.message}`));
            } else {
              // Give the printer a moment to process before closing
              setTimeout(() => {
                socket.end();
              }, 100);
            }
          });
        });
      });
      return { ok: true };
    },
  };
}

function currency(n) {
  const val = typeof n === "number" ? n : parseFloat(n || 0);
  return new Intl.NumberFormat(undefined, {
    style: "currency",
    currency: "EUR",
  }).format(val);
}

function row(left, right, width = 32) {
  const l = String(left);
  const r = String(right);
  const spaces = Math.max(1, width - l.length - r.length);
  return l + " ".repeat(spaces) + r;
}

module.exports = { createPrinter };
