import { useEffect, useState } from "react";

const API = (import.meta as ImportMeta & { env: { VITE_API_URL?: string } }).env.VITE_API_URL || "http://localhost:4000";
const GREETING = "Hi! I'm Genie. What would you like to eat today?";

type Msg = {
  role: "user" | "assistant";
  text: string;
  trace?: any[];
};

const freshChat = (): Msg[] => [{ role: "assistant", text: GREETING }];

export default function App() {
  const [token, setToken] = useState(localStorage.getItem("twiggy_token") || "");
  const [city, setCity] = useState("Bengaluru");
  const [diet, setDiet] = useState("veg");
  const [allergens, setAllergens] = useState("peanut");
  const [message, setMessage] = useState("");
  const [msgs, setMsgs] = useState<Msg[]>(freshChat);
  const [cart, setCart] = useState<any>({ items: [], total: 0 });
  const [loading, setLoading] = useState(false);
  const [history, setHistory] = useState<any[]>([]);

  // API request helper.
  async function request(path: string, body?: any) {
    const response = await fetch(API + path, {
      method: body ? "POST" : "GET",
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: "Bearer " + token } : {})
      },
      body: body ? JSON.stringify(body) : undefined
    });

    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Request failed");
    return data;
  }

  // Create user session.
  async function login() {
    try {
      const data = await request("/api/eval/token", {
        diet,
        allergens: allergens.split(",").map(x => x.trim()).filter(Boolean),
        city,
        budget: 500
      });

      setToken(data.token);
      localStorage.setItem("twiggy_token", data.token);
      newChat();
    } catch (error) {
      alert(String(error));
    }
  }

  async function refreshCart() {
    try {
      setCart(await request("/api/cart"));
    } catch (error) {
      console.error("Cart refresh failed:", error);
    }
  }

  useEffect(() => {
    if (token) refreshCart();
  }, [token]);

  // Clear the conversation only. The cart stays on the server.
  function newChat() {
    setHistory([]);
    setMessage("");
    setMsgs(freshChat());
  }

  async function send() {
    if (!message.trim() || !token || loading) return;

    const text = message.trim();
    setMessage("");
    setMsgs(previous => [...previous, { role: "user", text }]);
    setLoading(true);

    try {
      const data = await request("/api/chat", { message: text, history });

      setMsgs(previous => [
        ...previous,
        { role: "assistant", text: data.reply, trace: data.trace }
      ]);
      setHistory(data.history || []);
    } catch (error) {
      setMsgs(previous => [
        ...previous,
        { role: "assistant", text: "Sorry, something went wrong: " + String(error) }
      ]);
    } finally {
      // Refresh even after errors, as an action may have completed.
      await refreshCart();
      setLoading(false);
    }
  }

  function logout() {
    localStorage.removeItem("twiggy_token");
    setToken("");
    setCart({ items: [], total: 0 });
    newChat();
  }

  return (
    <main className="shell">
      <header>
        <div className="brand">
          <span className="logo">✦</span>
          <div>
            <h1>Twiggy Genie</h1>
            <small>Your AI food-ordering companion</small>
          </div>
        </div>
        <span className="pill">MCP-powered</span>
      </header>

      {!token ? (
        <section className="setup card">
          <h2>Welcome to Genie</h2>
          <p>Set up a test user profile to start ordering.</p>

          <label>
            City
            <select value={city} onChange={e => setCity(e.target.value)}>
              {["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"].map(item => (
                <option key={item} value={item}>{item}</option>
              ))}
            </select>
          </label>

          <label>
            Diet
            <select value={diet} onChange={e => setDiet(e.target.value)}>
              <option value="veg">Vegetarian</option>
              <option value="jain">Jain</option>
              <option value="eggetarian">Eggetarian</option>
              <option value="nonveg">Non-vegetarian</option>
            </select>
          </label>

          <label>
            Allergens (comma separated)
            <input
              value={allergens}
              onChange={e => setAllergens(e.target.value)}
              placeholder="peanut, dairy"
            />
          </label>

          <button onClick={login}>Create test session</button>
        </section>
      ) : (
        <div className="layout">
          <section className="chat card">
            <div className="chathead">
              <div>
                <b>Genie chat</b>
                <small>Ask naturally. I'll handle the details.</small>
              </div>
              <button className="ghost" onClick={newChat} disabled={loading}>
                New chat
              </button>
              <button className="ghost" onClick={logout} disabled={loading}>
                Sign out
              </button>
            </div>

            <div className="messages">
              {msgs.map((item, index) => (
                <div className={"message " + item.role} key={index}>
                  <div>{item.text}</div>

                  {item.trace && item.trace.length > 0 && (
                    <details>
                      <summary>Tool calls ({item.trace.length})</summary>
                      {item.trace.map((call, callIndex) => (
                        <pre key={callIndex}>
                          {call.tool} {JSON.stringify(call.args)}
                        </pre>
                      ))}
                    </details>
                  )}
                </div>
              ))}

              {loading && <div className="message assistant">Genie is thinking...</div>}
            </div>

            <div className="composer">
              <input
                value={message}
                onChange={e => setMessage(e.target.value)}
                onKeyDown={e => {
                  if (e.key === "Enter") send();
                }}
                placeholder="What would you like to eat?"
                disabled={loading}
              />
              <button disabled={loading || !message.trim()} onClick={send}>
                {loading ? "Sending..." : "Send ↑"}
              </button>
            </div>
          </section>

          <aside className="cart card">
            <div className="carthead">
              <h2>Your cart</h2>
              <span className="pill">Live</span>
            </div>

            {cart.items?.length > 0 ? (
              cart.items.map((item: any) => (
                <div className="cartitem" key={item.dishId}>
                  <div>
                    <b>{item.name}</b>
                    <small>{item.restaurant} · Qty {item.quantity}</small>
                  </div>
                  <strong>₹{item.lineTotal}</strong>
                </div>
              ))
            ) : (
              <p className="muted">
                Your cart is empty. Ask Genie to find something delicious.
              </p>
            )}

            <div className="total">
              <span>Total</span>
              <b>₹{cart.total || 0}</b>
            </div>

            <p className="hint">
              Genie will show an order preview and wait for your approval before placing an order.
            </p>
          </aside>
        </div>
      )}

      <footer>Built with React · Express · PostgreSQL · MCP · Gemini</footer>
    </main>
  );
}