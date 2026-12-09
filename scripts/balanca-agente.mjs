#!/usr/bin/env node
/**
 * NKway · Agente local para BALANÇA (USB / RS-232 / Ethernet) — protótipo opcional.
 *
 * Por que existe: o navegador não consegue abrir portas seriais nem sockets TCP.
 * O PDV precisa de um processo local que converse com a balança e exponha
 *     GET http://127.0.0.1:9901/peso  →  { pesoKg: number, estavel: boolean, unidade: "kg" }
 *
 * Uso:
 *   node scripts/balanca-agente.mjs --simular          # demonstração sem hardware (Ctrl+C para sair)
 *   node scripts/balanca-agente.mjs --serial COM3 9600 # RS-232 e USB-Prolifc/CH340/FTDI (Windows: COMx, Linux: /dev/ttyUSB0)
 *   node scripts/balanca-agente.mjs --tcp 192.168.0.50 8899   # balanças Ethernet (Filizola/Platina/Toledo)
 *   node scripts/balanca-agente.mjs --tcp 10.0.0.21 8090      # some Toledo
 *
 * Requisitos: Node 18+. Para --serial instale: npm i serialport   (ou rode via npx com o pacote disponível).
 *
 * Protocolo: "Toledo ENQ" para as mais comuns (Toledo Prix 3/Fit, Filizola, Mondial):
 *   Host → balança:  ENQ  (0x05)
 *   Balança → Host:  STX PPPPP ETX (0x02 … 0x03)  — peso estável
 *                    STX IIIII ETX                — instável
 *                    STX NNNNN ETX                — negativo
 *                    STX SSSSS ETX                — sobrecarga
 *   PPPPP = peso em gramas (5 dígitos). Para outras casas decimais, divida conforme a balança.
 */

import net from "node:net";
import http from "node:http";

const args = process.argv.slice(2);
const modo = args[0];

function parsearResposta(buf) {
  const texto = buf.toString("ascii").trim();
  const m = /^\x02([A-Za-z\d]{5})\x03/.exec(texto);
  if (!m) return { pesoKg: null, estavel: false, bruto: texto, erro: "sem eco STX/ETX" };
  const c = m[1];
  if (/^IIIII$/i.test(c)) return { pesoKg: null, estavel: false, instavel: true, bruto: texto };
  if (/^NNNNN$/i.test(c)) return { pesoKg: -1, estavel: true, negativo: true, bruto: texto };
  if (/^SSSSS$/i.test(c)) return { pesoKg: null, estavel: true, sobrecarga: true, bruto: texto };
  const gramas = Number(c);
  if (!Number.isFinite(gramas)) return { pesoKg: null, estavel: false, erro: "dígitos inválidos", bruto: texto };
  return { pesoKg: gramas / 1000, estavel: true, instavel: false, bruto: texto };
}

// ---------------- SIMULADOR
function simular() {
  let i = 0;
  http.createServer((req, res) => {
    if (req.url !== "/peso") { res.writeHead(404).end("{}"); return; }
    i += 1;
    const peso = i < 3 ? 0 : Number((0.125 * i).toFixed(3));
    res.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-store" });
    res.end(JSON.stringify({ pesoKg: peso, estavel: peso > 0, unidade: "kg", simulado: true }));
  }).listen(9901, () => console.log("Simulador de balança em http://127.0.0.1:9901/peso (seg=3, peso crescente de 0,125 kg)"));
}

// ---------------- SERIAL
async function serial(porta, baud) {
  let SerialPort;
  try { ({ SerialPort } = await import("serialport")); }
  catch { console.error("Para RS-232/USB instale o driver e o pacote:  npm i serialport"); process.exit(1); }
  const port = new SerialPort({ path: porta, baudRate: baud, dataBits: 8, parity: "none", stopBits: 1 });
  const pegaUma = () => new Promise((resolve, reject) => {
    let buf = Buffer.alloc(0);
    const onData = (d) => {
      buf = Buffer.concat([buf, d]);
      if (buf.includes(0x03)) { port.off("data", onData); resolve(buf); }
    };
    port.on("data", onData);
    port.write(Buffer.from([0x05]));
    setTimeout(() => { port.off("data", onData); reject(new Error("tempo esgotado")); }, 1500);
  });
  http.createServer(async (req, res) => {
    if (req.url !== "/peso") { res.writeHead(404).end("{}"); return; }
    try { res.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-store" }).end(JSON.stringify({ ...parsearResposta(await pegaUma()), unidade: "kg" })); }
    catch (e) { res.writeHead(502, { "Content-Type": "application/json" }).end(JSON.stringify({ erro: String(e.message) })); }
  }).listen(9901, () => console.log(`Balança serial ${porta} @ ${baud} → http://127.0.0.1:9901/peso`));
}

// ---------------- TCP (Ethernet)
function tcp(host, port) {
  http.createServer((req, res) => {
    if (req.url !== "/peso") { res.writeHead(404).end("{}"); return; }
    const sock = net.createConnection({ host, port, timeout: 1500 });
    let buf = Buffer.alloc(0);
    const ok = (code, body) => res.writeHead(code, { "Content-Type": "application/json" }).end(JSON.stringify(body));
    sock.on("data", (d) => { buf = Buffer.concat([buf, d]); if (buf.includes(0x03)) { sock.destroy(); ok(200, { ...parsearResposta(buf), unidade: "kg" }); } });
    sock.on("timeout", () => { sock.destroy(); ok(504, { erro: "balança não respondeu (timeout)" }); });
    sock.on("error", (e) => ok(502, { erro: e.message }));
    sock.on("connect", () => sock.write(Buffer.from([0x05])));
  }).listen(9901, () => console.log(`Balança TCP ${host}:${port} → http://127.0.0.1:9901/peso`));
}

if (modo === "--simular") simular();
else if (modo === "--serial") serial(args[1] || "COM3", Number(args[2] || 9600));
else if (modo === "--tcp") tcp(args[1] || "127.0.0.1", Number(args[2] || 8899));
else { console.error("Uso: node scripts/balanca-agente.mjs --simular | --serial COMx [baud] | --tcp IP PORTA"); process.exit(1); }
