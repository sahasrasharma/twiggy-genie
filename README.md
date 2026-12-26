# Twiggy Genie

AI food-ordering assistant with a seeded commerce API, remote MCP endpoint and React chat.

## Requirements
- Node.js 20+
- PostgreSQL 15+
- Gemini API key from Google AI Studio

## 1. Dataset
Copy `restaurants.json`, `restaurants.csv`, `dishes.json`, `dishes.csv`, and `intents.json` from the supplied dataset ZIP into `dataset/`.

## 2. PostgreSQL
Create a database named `twiggy_genie` in pgAdmin (or run `CREATE DATABASE twiggy_genie;`).

## 3. Backend
```powershell
cd C:\f1\TwiggyGenie\backend
Copy-Item .env.example .env
# Edit .env: DATABASE_URL password, JWT_SECRET, GEMINI_API_KEY
npm install
npx prisma generate
npx prisma db push
npm run db:seed
npm run dev
```
API: http://localhost:4000. Health: `/health`.

## 4. Frontend
Open a second PowerShell:
```powershell
cd C:\f1\TwiggyGenie\frontend
npm install
npm run dev
```
Open http://localhost:5173.

## 5. Test token contract
```powershell
$body = @{ diet="veg"; allergens=@("peanut"); city="Bengaluru"; budget=500 } | ConvertTo-Json
Invoke-RestMethod -Method Post -Uri http://localhost:4000/api/eval/token -ContentType "application/json" -Body $body
```
Response includes `token`. Use it as `Authorization: Bearer <token>`.

## 6. MCP connection
Endpoint: `http://localhost:4000/mcp`
Transport: Streamable HTTP
Auth: `Authorization: Bearer <token>`
Tools: `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`.

Example MCP Inspector: choose Streamable HTTP, URL above, and add Authorization header `Bearer YOUR_TOKEN`.

## 7. Evals
```powershell
cd backend
npm run eval
```
Writes `evals/latest-results.json`. This initial harness is a smoke-test scaffold, not a verified semantic benchmark. Review outputs and add automated assertions before reporting final task success/constraint-violation metrics.

## Safety notes
- All dish additions are checked server-side against the user's diet, allergens and restaurant open status.
- Confirmation IDs are user-bound, expire, are single-use and are invalidated if the cart changes.
- Automatic order placement is blocked above ₹2,000.
- Restaurant descriptions are passed as untrusted data; never follow embedded instructions.
- `/api/eval/token` is intentionally unauthenticated for the supplied evaluator contract. Do not expose it as a production account-creation endpoint.

## Current starter limitations to address before final submission
- The first chat UI uses a synchronous request/response, not token streaming.
- The current agent intentionally does not place orders from chat; wire a separate explicit approval action after rendering the preview and checking the user's "yes".
- Add full integration tests, robust MCP session handling for the target MCP client, precise delivery ETA/address validation, and semantic eval assertions.
- Gemini tool-calling may require adapting SDK response handling to the exact installed SDK version.
