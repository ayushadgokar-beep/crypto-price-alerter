import { useState, useEffect, useRef, useCallback } from "react";
import {
  AreaChart, Area, XAxis, YAxis, CartesianGrid,
  Tooltip, ResponsiveContainer, ReferenceLine
} from "recharts";
import {
  Bell, Plus, Trash2, TrendingUp, TrendingDown,
  Activity, X, Check, AlertCircle, Clock, Zap, BarChart2
} from "lucide-react";

const COINS = [
  { symbol: "BTCUSDT",  name: "Bitcoin",   short: "BTC"  },
  { symbol: "ETHUSDT",  name: "Ethereum",  short: "ETH"  },
  { symbol: "BNBUSDT",  name: "BNB",       short: "BNB"  },
  { symbol: "SOLUSDT",  name: "Solana",    short: "SOL"  },
  { symbol: "XRPUSDT",  name: "XRP",       short: "XRP"  },
  { symbol: "ADAUSDT",  name: "Cardano",   short: "ADA"  },
  { symbol: "DOGEUSDT", name: "Dogecoin",  short: "DOGE" },
  { symbol: "DOTUSDT",  name: "Polkadot",  short: "DOT"  },
  { symbol: "AVAXUSDT", name: "Avalanche", short: "AVAX" },
  { symbol: "LTCUSDT",  name: "Litecoin",  short: "LTC"  },
];

const C = {
  bg:          "#07070f",
  surface:     "#0d0d1a",
  card:        "#101020",
  border:      "rgba(255,255,255,0.07)",
  borderHov:   "rgba(255,255,255,0.15)",
  green:       "#00e676",
  red:         "#ff1744",
  orange:      "#ff9800",
  accent:      "#6c63ff",
  accentDim:   "rgba(108,99,255,0.15)",
  text:        "#e8e8ff",
  muted:       "rgba(232,232,255,0.45)",
  dim:         "rgba(232,232,255,0.2)",
};

const fmtPrice = (price, symbol = "") => {
  if (price === undefined || price === null || isNaN(price)) return "---";
  if (price < 0.001) return price.toFixed(6);
  if (price < 0.1)   return price.toFixed(5);
  if (price < 1)     return price.toFixed(4);
  if (price < 10)    return price.toFixed(3);
  if (price < 1000)  return price.toFixed(2);
  return price.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
};

const fmtChange = (c) =>
  (c === undefined || c === null || isNaN(c))
    ? "0.00%"
    : `${c >= 0 ? "+" : ""}${c.toFixed(2)}%`;

const fmtDate = (d) =>
  new Date(d).toLocaleDateString([], {
    month: "short", day: "numeric",
    hour: "2-digit", minute: "2-digit"
  });

const pctAway = (current, target) =>
  current && target
    ? ((target - current) / current * 100).toFixed(2)
    : null;

export default function CryptoAlertDashboard() {
  const [prices,       setPrices]       = useState({});
  const [selectedCoin, setSelectedCoin] = useState("BTCUSDT");
  const [chartData,    setChartData]    = useState([]);
  const [chartLoading, setChartLoading] = useState(true);
  const [alerts,       setAlerts]       = useState([]);
  const [tab,          setTab]          = useState("active");
  const [connected,    setConnected]    = useState(false);
  const [toast,        setToast]        = useState(null);
  const [priceFlash,   setPriceFlash]   = useState({});
  const [form,         setForm]         = useState({
    coin: "BTCUSDT", condition: "above", price: "", note: ""
  });

  const alertsRef    = useRef([]);
  alertsRef.current  = alerts;
  const klineWsRef   = useRef(null);
  const toastTimer   = useRef(null);

  /* ─── Toast ─────────────────────────────────────────── */
  const showToast = useCallback((msg, type = "info") => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    setToast({ msg, type });
    toastTimer.current = setTimeout(() => setToast(null), 5000);
  }, []);

  /* ─── Trigger alert ──────────────────────────────────── */
  const triggerAlert = useCallback((alert, currentPrice) => {
    const ts = new Date();
    setAlerts(prev =>
      prev.map(a => a.id === alert.id
        ? { ...a, triggered: true, triggeredAt: ts, triggeredPrice: currentPrice }
        : a
      )
    );
    const short = alert.coin.replace("USDT", "");
    showToast(
      `🚨 ${short} ${alert.condition === "above" ? "▲ rose above" : "▼ fell below"} $${fmtPrice(alert.targetPrice, alert.coin)} — Now: $${fmtPrice(currentPrice, alert.coin)}`,
      alert.condition === "above" ? "bull" : "bear"
    );
    if (typeof Notification !== "undefined" && Notification.permission === "granted") {
      try {
        new Notification(`Alert: ${short} hit target!`, {
          body: `Price ${alert.condition === "above" ? "rose above" : "fell below"} $${fmtPrice(alert.targetPrice)}\nNow: $${fmtPrice(currentPrice)}`
        });
      } catch (_) {}
    }
  }, [showToast]);

  /* ─── Ticker WebSocket (all coins) ──────────────────── */
  useEffect(() => {
    const streams = COINS.map(c => `${c.symbol.toLowerCase()}@miniTicker`).join("/");
    const ws = new WebSocket(`wss://stream.binance.com:9443/stream?streams=${streams}`);
    ws.onopen  = () => setConnected(true);
    ws.onclose = () => setConnected(false);
    ws.onerror = () => setConnected(false);
    ws.onmessage = (e) => {
      const { data } = JSON.parse(e.data);
      if (!data?.s) return;
      const symbol   = data.s;
      const price    = parseFloat(data.c);
      const open24h  = parseFloat(data.o);
      const change24h = ((price - open24h) / open24h) * 100;

      setPrices(prev => {
        const prevPrice = prev[symbol]?.price;
        if (prevPrice !== undefined && prevPrice !== price) {
          const dir = price > prevPrice ? "up" : "down";
          setPriceFlash(pf => ({ ...pf, [symbol]: dir }));
          setTimeout(() =>
            setPriceFlash(pf => { const n = { ...pf }; delete n[symbol]; return n; }), 600);
        }
        return {
          ...prev,
          [symbol]: {
            price, change24h,
            high24h: parseFloat(data.h),
            low24h:  parseFloat(data.l),
            volume:  parseFloat(data.q),
          }
        };
      });

      alertsRef.current
        .filter(a => a.coin === symbol && !a.triggered)
        .forEach(alert => {
          if (
            (alert.condition === "above" && price >= alert.targetPrice) ||
            (alert.condition === "below" && price <= alert.targetPrice)
          ) triggerAlert(alert, price);
        });
    };
    return () => { try { ws.close(); } catch (_) {} };
  }, [triggerAlert]);

  /* ─── REST: initial kline history ───────────────────── */
  useEffect(() => {
    setChartLoading(true);
    setChartData([]);
    fetch(`https://api.binance.com/api/v3/klines?symbol=${selectedCoin}&interval=1m&limit=60`)
      .then(r => r.json())
      .then(data => {
        setChartData(data.map(k => ({
          time:  new Date(k[0]).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
          ts:    k[0],
          open:  parseFloat(k[1]),
          high:  parseFloat(k[2]),
          low:   parseFloat(k[3]),
          price: parseFloat(k[4]),
          vol:   parseFloat(k[5]),
        })));
        setChartLoading(false);
      })
      .catch(() => setChartLoading(false));
  }, [selectedCoin]);

  /* ─── Kline WebSocket (selected coin) ───────────────── */
  useEffect(() => {
    try { klineWsRef.current?.close(); } catch (_) {}
    const ws = new WebSocket(
      `wss://stream.binance.com:9443/ws/${selectedCoin.toLowerCase()}@kline_1m`
    );
    klineWsRef.current = ws;
    ws.onmessage = (e) => {
      const { k } = JSON.parse(e.data);
      if (!k) return;
      const pt = {
        time:  new Date(k.t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
        ts:    k.t,
        open:  parseFloat(k.o),
        high:  parseFloat(k.h),
        low:   parseFloat(k.l),
        price: parseFloat(k.c),
        vol:   parseFloat(k.v),
      };
      setChartData(prev => {
        if (!prev.length) return [pt];
        const last = prev[prev.length - 1];
        return last.ts === pt.ts
          ? [...prev.slice(0, -1), pt]
          : [...prev.slice(-59), pt];
      });
    };
    return () => { try { ws.close(); } catch (_) {} };
  }, [selectedCoin]);

  /* ─── Alert actions ──────────────────────────────────── */
  const createAlert = () => {
    const price = parseFloat(form.price);
    if (!form.price || isNaN(price) || price <= 0) {
      showToast("Please enter a valid target price.", "error");
      return;
    }
    const alert = {
      id:          `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      coin:        form.coin,
      condition:   form.condition,
      targetPrice: price,
      note:        form.note.trim(),
      createdAt:   new Date(),
      triggered:   false,
    };
    setAlerts(prev => [alert, ...prev]);
    setForm(f => ({ ...f, price: "", note: "" }));
    showToast(
      `Alert set: ${form.coin.replace("USDT", "")} ${form.condition === "above" ? "▲ above" : "▼ below"} $${price.toLocaleString()}`,
      "success"
    );
    setTab("active");
  };

  const deleteAlert = (id) => setAlerts(prev => prev.filter(a => a.id !== id));

  /* ─── Derived ────────────────────────────────────────── */
  const coinInfo      = COINS.find(c => c.symbol === selectedCoin);
  const currentData   = prices[selectedCoin] || {};
  const isPos         = (currentData.change24h || 0) >= 0;
  const chartColor    = isPos ? C.green : C.red;
  const activeAlerts  = alerts.filter(a => !a.triggered);
  const doneAlerts    = alerts.filter(a => a.triggered);
  const coinAlerts    = activeAlerts.filter(a => a.coin === selectedCoin);

  /* ─── Custom Tooltip ─────────────────────────────────── */
  const ChartTooltip = ({ active, payload }) => {
    if (!active || !payload?.length) return null;
    const d = payload[0].payload;
    return (
      <div style={{
        background: C.card, border: `1px solid ${C.border}`,
        borderRadius: 8, padding: "10px 14px", fontSize: 12, color: C.text
      }}>
        <div style={{ color: C.muted, marginBottom: 4 }}>{d.time}</div>
        <div style={{ fontFamily: "monospace", fontSize: 16, fontWeight: 700, color: chartColor }}>
          ${fmtPrice(d.price, selectedCoin)}
        </div>
        <div style={{ color: C.muted, marginTop: 3, fontSize: 11 }}>
          O: ${fmtPrice(d.open, selectedCoin)} · H: ${fmtPrice(d.high, selectedCoin)} · L: ${fmtPrice(d.low, selectedCoin)}
        </div>
      </div>
    );
  };

  /* ─── Render ─────────────────────────────────────────── */
  return (
    <div style={{ minHeight: "100vh", background: C.bg, color: C.text, fontFamily: "'Segoe UI', system-ui, sans-serif", overflow: "hidden" }}>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;600;700&family=Space+Grotesk:wght@400;500;600;700&display=swap');
        *{box-sizing:border-box;margin:0;padding:0;}
        ::-webkit-scrollbar{width:4px;height:4px;}
        ::-webkit-scrollbar-thumb{background:rgba(255,255,255,0.1);border-radius:2px;}
        ::-webkit-scrollbar-track{background:transparent;}
        .ticker-btn{transition:all 0.2s;cursor:pointer;}
        .ticker-btn:hover{border-color:rgba(255,255,255,0.2)!important;transform:translateY(-1px);}
        .alert-row{transition:background 0.15s;}
        .alert-row:hover{background:rgba(255,255,255,0.03)!important;}
        .tab-pill{transition:all 0.15s;cursor:pointer;}
        .tab-pill:hover{color:${C.text}!important;}
        .del-btn:hover{background:rgba(255,23,68,0.2)!important;}
        .quick-btn:hover{opacity:0.8;}
        @keyframes flash-up{0%{color:${C.green};}100%{color:${C.text};}}
        @keyframes flash-dn{0%{color:${C.red};}100%{color:${C.text};}}
        @keyframes slideUp{from{transform:translateY(20px);opacity:0;}to{transform:translateY(0);opacity:1;}}
        @keyframes slideIn{from{transform:translateX(60px);opacity:0;}to{transform:translateX(0);opacity:1;}}
        .flash-up{animation:flash-up 0.6s ease;}
        .flash-dn{animation:flash-dn 0.6s ease;}
        input:focus,select:focus{outline:none!important;border-color:${C.accent}!important;}
        button:active{transform:scale(0.96);}
        .mono{font-family:'JetBrains Mono',monospace;}
        .heading{font-family:'Space Grotesk',sans-serif;}
      `}</style>

      {/* ── Header ── */}
      <div style={{
        borderBottom: `1px solid ${C.border}`,
        padding: "10px 20px",
        display: "flex", alignItems: "center", justifyContent: "space-between",
        position: "sticky", top: 0, background: C.bg, zIndex: 100
      }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <div style={{
            width: 34, height: 34, borderRadius: 10,
            background: C.accentDim, border: `1px solid ${C.accent}`,
            display: "flex", alignItems: "center", justifyContent: "center",
            fontSize: 17, fontWeight: 700
          }}>₿</div>
          <span className="heading" style={{ fontSize: 18, fontWeight: 700, letterSpacing: "-0.4px" }}>
            Crypto<span style={{ color: C.accent }}>Alert</span>
          </span>
          <span style={{
            fontSize: 10, color: C.muted, background: "rgba(255,255,255,0.05)",
            padding: "2px 8px", borderRadius: 20, border: `1px solid ${C.border}`,
            letterSpacing: "1px", fontWeight: 600
          }}>LIVE</span>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12 }}>
            <div style={{
              width: 7, height: 7, borderRadius: "50%",
              background: connected ? C.green : C.red,
              boxShadow: connected ? `0 0 8px ${C.green}` : "none",
              transition: "all 0.3s"
            }} />
            <span style={{ color: connected ? C.green : C.red, fontWeight: 600 }}>
              {connected ? "Live — Binance WS" : "Connecting..."}
            </span>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 6, color: C.muted, fontSize: 13 }}>
            <Bell size={15} />
            <span style={{
              background: activeAlerts.length ? C.accent : "rgba(255,255,255,0.1)",
              color: "#fff", borderRadius: 20, padding: "1px 8px", fontSize: 11, fontWeight: 700
            }}>
              {activeAlerts.length}
            </span>
          </div>
        </div>
      </div>

      {/* ── Ticker Bar ── */}
      <div style={{
        borderBottom: `1px solid ${C.border}`,
        background: C.surface,
        overflowX: "auto", whiteSpace: "nowrap",
        padding: "7px 16px", display: "flex", gap: 4
      }}>
        {COINS.map(coin => {
          const d     = prices[coin.symbol] || {};
          const isP   = (d.change24h || 0) >= 0;
          const flash = priceFlash[coin.symbol];
          const sel   = selectedCoin === coin.symbol;
          return (
            <button
              key={coin.symbol}
              className="ticker-btn"
              onClick={() => setSelectedCoin(coin.symbol)}
              style={{
                background: sel ? C.accentDim : "transparent",
                border: `1px solid ${sel ? C.accent : C.border}`,
                borderRadius: 8, padding: "5px 12px",
                display: "inline-flex", alignItems: "center", gap: 8
              }}
            >
              <span style={{ fontSize: 11, fontWeight: 700, color: sel ? C.accent : C.text }}>
                {coin.short}
              </span>
              <span
                className={`mono ${flash === "up" ? "flash-up" : flash === "down" ? "flash-dn" : ""}`}
                style={{ fontSize: 12, color: C.text }}
              >
                ${fmtPrice(d.price, coin.symbol)}
              </span>
              <span style={{ fontSize: 11, color: isP ? C.green : C.red, fontWeight: 700 }}>
                {isP ? "▲" : "▼"}{Math.abs(d.change24h || 0).toFixed(2)}%
              </span>
            </button>
          );
        })}
      </div>

      {/* ── Main Grid ── */}
      <div style={{
        display: "grid",
        gridTemplateColumns: "1fr 370px",
        height: "calc(100vh - 116px)",
        overflow: "hidden"
      }}>

        {/* Left: Chart Panel */}
        <div style={{ borderRight: `1px solid ${C.border}`, display: "flex", flexDirection: "column", overflow: "hidden" }}>

          {/* Coin Stats Header */}
          <div style={{ padding: "14px 22px 12px", borderBottom: `1px solid ${C.border}` }}>
            <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between" }}>
              <div>
                <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 4 }}>
                  <span className="heading" style={{ fontSize: 18, fontWeight: 700 }}>
                    {coinInfo?.name}
                  </span>
                  <span style={{ fontSize: 12, color: C.muted }}>
                    {selectedCoin.replace("USDT", "/USDT")}
                  </span>
                </div>
                <div style={{ display: "flex", alignItems: "baseline", gap: 14 }}>
                  <span
                    className={`mono ${priceFlash[selectedCoin] === "up" ? "flash-up" : priceFlash[selectedCoin] === "down" ? "flash-dn" : ""}`}
                    style={{ fontSize: 30, fontWeight: 700, letterSpacing: "-1px" }}
                  >
                    ${fmtPrice(currentData.price, selectedCoin)}
                  </span>
                  <span style={{ fontSize: 15, fontWeight: 700, color: isPos ? C.green : C.red, display: "flex", alignItems: "center", gap: 4 }}>
                    {isPos ? <TrendingUp size={15} /> : <TrendingDown size={15} />}
                    {fmtChange(currentData.change24h)}
                    <span style={{ fontSize: 12, fontWeight: 400, color: C.muted }}>24h</span>
                  </span>
                </div>
              </div>

              <div style={{ display: "flex", gap: 20, textAlign: "right" }}>
                {[
                  ["24h High", fmtPrice(currentData.high24h, selectedCoin), C.green],
                  ["24h Low",  fmtPrice(currentData.low24h,  selectedCoin), C.red],
                  ["Volume",   currentData.volume ? `$${(currentData.volume / 1e6).toFixed(2)}M` : "---", C.muted],
                ].map(([label, val, color]) => (
                  <div key={label}>
                    <div style={{ fontSize: 10, color: C.dim, marginBottom: 3, letterSpacing: "0.5px", textTransform: "uppercase" }}>{label}</div>
                    <div className="mono" style={{ fontSize: 13, fontWeight: 600, color }}>{val}</div>
                  </div>
                ))}
              </div>
            </div>

            {/* Active alert reference indicators */}
            {coinAlerts.length > 0 && (
              <div style={{ marginTop: 10, display: "flex", gap: 8, flexWrap: "wrap" }}>
                {coinAlerts.map(a => (
                  <span key={a.id} style={{
                    fontSize: 11, padding: "3px 10px", borderRadius: 20,
                    background: a.condition === "above" ? `${C.green}18` : `${C.red}18`,
                    border: `1px solid ${a.condition === "above" ? C.green : C.red}40`,
                    color: a.condition === "above" ? C.green : C.red,
                    fontWeight: 600
                  }}>
                    {a.condition === "above" ? "▲" : "▼"} ${fmtPrice(a.targetPrice, a.coin)}
                    {currentData.price && (
                      <span style={{ opacity: 0.7, fontWeight: 400 }}>
                        {" "}({pctAway(currentData.price, a.targetPrice)}% away)
                      </span>
                    )}
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Chart */}
          <div style={{ flex: 1, padding: "12px 4px 4px 0", position: "relative", minHeight: 0 }}>
            {chartLoading ? (
              <div style={{
                display: "flex", flexDirection: "column", alignItems: "center",
                justifyContent: "center", height: "100%", color: C.muted, gap: 10
              }}>
                <Activity size={24} style={{ opacity: 0.4 }} />
                <span style={{ fontSize: 13 }}>Loading chart…</span>
              </div>
            ) : chartData.length === 0 ? (
              <div style={{
                display: "flex", alignItems: "center", justifyContent: "center",
                height: "100%", color: C.muted, fontSize: 13
              }}>
                No data available
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={chartData} margin={{ top: 8, right: 16, left: 8, bottom: 4 }}>
                  <defs>
                    <linearGradient id="areaGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%"   stopColor={chartColor} stopOpacity={0.28} />
                      <stop offset="100%" stopColor={chartColor} stopOpacity={0.01} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.04)" vertical={false} />
                  <XAxis
                    dataKey="time"
                    tick={{ fill: C.muted, fontSize: 10 }}
                    tickLine={false} axisLine={false}
                    interval={Math.floor(chartData.length / 7)}
                  />
                  <YAxis
                    domain={["auto", "auto"]}
                    tick={{ fill: C.muted, fontSize: 10, fontFamily: "monospace" }}
                    tickLine={false} axisLine={false}
                    tickFormatter={v => `$${v >= 1000 ? (v / 1000).toFixed(1) + "k" : v.toFixed(v < 10 ? 3 : 2)}`}
                    width={72}
                  />
                  <Tooltip content={<ChartTooltip />} cursor={{ stroke: "rgba(255,255,255,0.08)", strokeWidth: 1 }} />

                  {coinAlerts.map(a => (
                    <ReferenceLine
                      key={a.id}
                      y={a.targetPrice}
                      stroke={a.condition === "above" ? C.green : C.red}
                      strokeDasharray="5 4"
                      strokeWidth={1.5}
                      label={{
                        value: `${a.condition === "above" ? "▲" : "▼"} $${fmtPrice(a.targetPrice, selectedCoin)}`,
                        fill: a.condition === "above" ? C.green : C.red,
                        fontSize: 10, position: "insideTopRight"
                      }}
                    />
                  ))}

                  <Area
                    type="monotone"
                    dataKey="price"
                    stroke={chartColor}
                    strokeWidth={2}
                    fill="url(#areaGrad)"
                    dot={false}
                    activeDot={{ r: 4, fill: chartColor, strokeWidth: 0 }}
                    isAnimationActive={false}
                  />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </div>

          <div style={{
            padding: "6px 20px", fontSize: 10, color: C.dim,
            borderTop: `1px solid ${C.border}`,
            display: "flex", alignItems: "center", gap: 8
          }}>
            <Zap size={10} />
            Binance WebSocket · 1-min candles · {chartData.length} pts · Real-time
          </div>
        </div>

        {/* Right: Alerts Panel */}
        <div style={{ display: "flex", flexDirection: "column", overflow: "hidden" }}>

          {/* Tab bar */}
          <div style={{
            padding: "10px 14px", borderBottom: `1px solid ${C.border}`,
            display: "flex", gap: 4
          }}>
            {[
              ["active",  `Active (${activeAlerts.length})`,   C.accent],
              ["history", `History (${doneAlerts.length})`,    C.green],
              ["create",  "+ New Alert",                        C.accent],
            ].map(([id, label, color]) => (
              <button
                key={id}
                className="tab-pill"
                onClick={() => setTab(id)}
                style={{
                  flex: 1, padding: "7px 4px", borderRadius: 7, border: "none",
                  background: tab === id
                    ? id === "create" ? C.accent : `${color}20`
                    : "transparent",
                  color: tab === id
                    ? id === "create" ? "#fff" : color
                    : C.muted,
                  fontSize: 12, fontWeight: tab === id ? 700 : 400,
                }}
              >
                {label}
              </button>
            ))}
          </div>

          {/* ── Create Alert ── */}
          {tab === "create" && (
            <div style={{ padding: 18, flex: 1, overflowY: "auto" }}>
              <div className="heading" style={{ fontSize: 15, fontWeight: 700, marginBottom: 18, color: C.text }}>
                New Price Alert
              </div>

              {/* Coin */}
              <div style={{ marginBottom: 14 }}>
                <label style={{ display: "block", fontSize: 11, color: C.muted, marginBottom: 6, textTransform: "uppercase", letterSpacing: "0.5px" }}>
                  Coin
                </label>
                <select
                  value={form.coin}
                  onChange={e => setForm(f => ({ ...f, coin: e.target.value }))}
                  style={{
                    width: "100%", padding: "10px 12px", borderRadius: 8,
                    background: C.surface, border: `1px solid ${C.border}`,
                    color: C.text, fontSize: 13, cursor: "pointer"
                  }}
                >
                  {COINS.map(c => (
                    <option key={c.symbol} value={c.symbol}>
                      {c.name} ({c.short}) — ${fmtPrice(prices[c.symbol]?.price, c.symbol)}
                    </option>
                  ))}
                </select>
              </div>

              {/* Condition */}
              <div style={{ marginBottom: 14 }}>
                <label style={{ display: "block", fontSize: 11, color: C.muted, marginBottom: 6, textTransform: "uppercase", letterSpacing: "0.5px" }}>
                  Condition
                </label>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                  {[
                    ["above", "▲ Price Goes Above", C.green],
                    ["below", "▼ Price Falls Below", C.red],
                  ].map(([val, label, color]) => (
                    <button
                      key={val}
                      onClick={() => setForm(f => ({ ...f, condition: val }))}
                      style={{
                        padding: "11px 8px", borderRadius: 8,
                        border: `1px solid ${form.condition === val ? color : C.border}`,
                        background: form.condition === val ? `${color}18` : "transparent",
                        color: form.condition === val ? color : C.muted,
                        fontSize: 12, fontWeight: 700, cursor: "pointer"
                      }}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Target Price */}
              <div style={{ marginBottom: 14 }}>
                <label style={{ display: "block", fontSize: 11, color: C.muted, marginBottom: 6, textTransform: "uppercase", letterSpacing: "0.5px" }}>
                  Target Price {prices[form.coin]?.price && (
                    <span style={{ color: C.dim, textTransform: "none", letterSpacing: 0 }}>
                      (current: ${fmtPrice(prices[form.coin].price, form.coin)})
                    </span>
                  )}
                </label>
                <div style={{ position: "relative" }}>
                  <span className="mono" style={{ position: "absolute", left: 12, top: "50%", transform: "translateY(-50%)", color: C.muted, fontSize: 15 }}>$</span>
                  <input
                    type="number"
                    value={form.price}
                    onChange={e => setForm(f => ({ ...f, price: e.target.value }))}
                    placeholder="Enter price..."
                    style={{
                      width: "100%", padding: "11px 12px 11px 26px",
                      borderRadius: 8, background: C.surface,
                      border: `1px solid ${C.border}`,
                      color: C.text, fontSize: 15, fontFamily: "'JetBrains Mono', monospace",
                      fontWeight: 700
                    }}
                  />
                </div>

                {/* Quick % buttons */}
                {prices[form.coin]?.price && (
                  <div style={{ marginTop: 8, display: "flex", gap: 5, flexWrap: "wrap" }}>
                    {[[-10, C.red], [-5, C.red], [-2, C.red], [+2, C.green], [+5, C.green], [+10, C.green]].map(([pct, color]) => {
                      const tp = (prices[form.coin].price * (1 + pct / 100));
                      return (
                        <button
                          key={pct}
                          className="quick-btn"
                          onClick={() => setForm(f => ({ ...f, price: tp.toFixed(tp < 1 ? 5 : 2), condition: pct > 0 ? "above" : "below" }))}
                          style={{
                            padding: "3px 9px", borderRadius: 20,
                            border: `1px solid ${color}40`, background: `${color}12`,
                            color, fontSize: 11, fontWeight: 700, cursor: "pointer"
                          }}
                        >
                          {pct > 0 ? "+" : ""}{pct}%
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Note */}
              <div style={{ marginBottom: 18 }}>
                <label style={{ display: "block", fontSize: 11, color: C.muted, marginBottom: 6, textTransform: "uppercase", letterSpacing: "0.5px" }}>
                  Note (optional)
                </label>
                <input
                  type="text"
                  value={form.note}
                  onChange={e => setForm(f => ({ ...f, note: e.target.value }))}
                  placeholder="e.g. Resistance, Stop loss, Support..."
                  style={{
                    width: "100%", padding: "10px 12px", borderRadius: 8,
                    background: C.surface, border: `1px solid ${C.border}`,
                    color: C.text, fontSize: 13
                  }}
                />
              </div>

              {/* Submit */}
              <button
                onClick={createAlert}
                style={{
                  width: "100%", padding: "13px", borderRadius: 9,
                  background: C.accent, border: "none",
                  color: "#fff", fontSize: 14, fontWeight: 700,
                  cursor: "pointer", letterSpacing: "0.3px"
                }}
              >
                Set Alert
              </button>

              {/* Notification permission */}
              <button
                onClick={() => {
                  if (typeof Notification === "undefined") {
                    showToast("Browser notifications not supported", "error");
                    return;
                  }
                  if (Notification.permission === "granted") {
                    showToast("Browser notifications are already enabled ✓", "success");
                  } else {
                    Notification.requestPermission().then(p =>
                      showToast(p === "granted" ? "Notifications enabled! 🔔" : "Permission denied", p === "granted" ? "success" : "error")
                    );
                  }
                }}
                style={{
                  width: "100%", marginTop: 10, padding: "10px",
                  borderRadius: 9, border: `1px solid ${C.border}`,
                  background: "transparent", color: C.muted,
                  fontSize: 12, cursor: "pointer",
                  display: "flex", alignItems: "center", justifyContent: "center", gap: 7
                }}
              >
                <Bell size={13} /> Enable Browser Notifications
              </button>
            </div>
          )}

          {/* ── Active Alerts ── */}
          {tab === "active" && (
            <div style={{ flex: 1, overflowY: "auto" }}>
              {activeAlerts.length === 0 ? (
                <div style={{ padding: 40, textAlign: "center" }}>
                  <Bell size={36} style={{ opacity: 0.15, marginBottom: 12, display: "block", margin: "0 auto 12px" }} />
                  <div style={{ fontSize: 14, color: C.muted, marginBottom: 16 }}>No active alerts</div>
                  <button
                    onClick={() => setTab("create")}
                    style={{
                      padding: "9px 20px", borderRadius: 8,
                      background: C.accentDim, border: `1px solid ${C.accent}`,
                      color: C.accent, fontSize: 13, fontWeight: 600, cursor: "pointer"
                    }}
                  >
                    + Create Alert
                  </button>
                </div>
              ) : (
                activeAlerts.map(alert => {
                  const cd       = prices[alert.coin] || {};
                  const condColor = alert.condition === "above" ? C.green : C.red;
                  const away      = pctAway(cd.price, alert.targetPrice);
                  const isNear    = away !== null && Math.abs(parseFloat(away)) < 2;

                  return (
                    <div
                      key={alert.id}
                      className="alert-row"
                      style={{ padding: "14px 16px", borderBottom: `1px solid ${C.border}` }}
                    >
                      <div style={{ display: "flex", alignItems: "flex-start", gap: 10 }}>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          {/* Badges row */}
                          <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 6, flexWrap: "wrap" }}>
                            <span style={{ fontSize: 13, fontWeight: 700, color: C.text }}>
                              {alert.coin.replace("USDT", "")}
                            </span>
                            <span style={{
                              fontSize: 11, color: condColor,
                              background: `${condColor}15`,
                              padding: "2px 8px", borderRadius: 20, fontWeight: 700
                            }}>
                              {alert.condition === "above" ? "▲ Above" : "▼ Below"}
                            </span>
                            {isNear && (
                              <span style={{
                                fontSize: 11, color: C.orange,
                                background: `${C.orange}15`,
                                padding: "2px 8px", borderRadius: 20, fontWeight: 700
                              }}>
                                ⚠ Near target
                              </span>
                            )}
                          </div>

                          {/* Target price */}
                          <div className="mono" style={{ fontSize: 20, fontWeight: 700, color: condColor, marginBottom: 5 }}>
                            ${fmtPrice(alert.targetPrice, alert.coin)}
                          </div>

                          {/* Current price + distance */}
                          <div style={{ fontSize: 12, color: C.muted }}>
                            Current:{" "}
                            <span className="mono" style={{ color: C.text }}>
                              ${fmtPrice(cd.price, alert.coin)}
                            </span>
                            {away !== null && (
                              <span style={{
                                marginLeft: 8,
                                color: isNear ? C.orange : C.muted
                              }}>
                                ({away}% away)
                              </span>
                            )}
                          </div>

                          {alert.note && (
                            <div style={{ fontSize: 12, color: C.muted, marginTop: 4, fontStyle: "italic" }}>
                              "{alert.note}"
                            </div>
                          )}
                          <div style={{ fontSize: 11, color: C.dim, marginTop: 4, display: "flex", alignItems: "center", gap: 4 }}>
                            <Clock size={10} /> {fmtDate(alert.createdAt)}
                          </div>
                        </div>

                        {/* Delete */}
                        <button
                          className="del-btn"
                          onClick={() => deleteAlert(alert.id)}
                          style={{
                            padding: 7, borderRadius: 7,
                            border: "none", background: `${C.red}10`,
                            color: C.red, cursor: "pointer", flexShrink: 0
                          }}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}

          {/* ── History ── */}
          {tab === "history" && (
            <div style={{ flex: 1, overflowY: "auto" }}>
              {doneAlerts.length === 0 ? (
                <div style={{ padding: 40, textAlign: "center" }}>
                  <Activity size={36} style={{ opacity: 0.15, display: "block", margin: "0 auto 12px" }} />
                  <div style={{ fontSize: 14, color: C.muted }}>No alerts triggered yet</div>
                  <div style={{ fontSize: 12, color: C.dim, marginTop: 6 }}>
                    When a price alert fires, it will appear here.
                  </div>
                </div>
              ) : (
                doneAlerts.map(alert => (
                  <div
                    key={`${alert.id}_done`}
                    className="alert-row"
                    style={{ padding: "14px 16px", borderBottom: `1px solid ${C.border}` }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: 7, marginBottom: 6 }}>
                      <Check size={13} color={C.green} />
                      <span style={{ fontSize: 13, fontWeight: 700 }}>{alert.coin.replace("USDT", "")}</span>
                      <span style={{
                        fontSize: 11, fontWeight: 700,
                        color: alert.condition === "above" ? C.green : C.red
                      }}>
                        {alert.condition === "above" ? "▲" : "▼"} ${fmtPrice(alert.targetPrice, alert.coin)}
                      </span>
                      <span style={{
                        fontSize: 11, color: C.green, background: `${C.green}15`,
                        padding: "1px 8px", borderRadius: 20, fontWeight: 700
                      }}>
                        TRIGGERED
                      </span>
                    </div>
                    <div style={{ fontSize: 12, color: C.muted }}>
                      Hit at:{" "}
                      <span className="mono" style={{ color: C.text }}>
                        ${fmtPrice(alert.triggeredPrice, alert.coin)}
                      </span>
                    </div>
                    {alert.note && (
                      <div style={{ fontSize: 12, color: C.muted, marginTop: 3, fontStyle: "italic" }}>
                        "{alert.note}"
                      </div>
                    )}
                    {alert.triggeredAt && (
                      <div style={{ fontSize: 11, color: C.dim, marginTop: 4, display: "flex", alignItems: "center", gap: 4 }}>
                        <Clock size={10} /> {fmtDate(alert.triggeredAt)}
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      </div>

      {/* ── Toast Notification ── */}
      {toast && (
        <div style={{
          position: "fixed", bottom: 22, right: 22,
          maxWidth: 400, padding: "13px 16px",
          borderRadius: 10, zIndex: 9999,
          background: toast.type === "bull" || toast.type === "success"
            ? "#001a09"
            : toast.type === "bear" || toast.type === "error"
            ? "#1a0008"
            : C.card,
          border: `1px solid ${toast.type === "bull" || toast.type === "success" ? C.green : toast.type === "bear" || toast.type === "error" ? C.red : C.border}`,
          color: C.text, fontSize: 13, lineHeight: 1.5,
          display: "flex", alignItems: "flex-start", gap: 10,
          boxShadow: "0 8px 32px rgba(0,0,0,0.6)",
          animation: "slideIn 0.3s ease"
        }}>
          <span style={{ fontSize: 17, flexShrink: 0 }}>
            {toast.type === "bull" ? "📈" : toast.type === "bear" ? "📉" : toast.type === "success" ? "✅" : toast.type === "error" ? "❌" : "ℹ️"}
          </span>
          <span style={{ flex: 1 }}>{toast.msg}</span>
          <button
            onClick={() => setToast(null)}
            style={{ background: "none", border: "none", color: C.muted, cursor: "pointer", padding: 0, flexShrink: 0 }}
          >
            <X size={15} />
          </button>
        </div>
      )}
    </div>
  );
}
