# Architecture

- React/Vite frontend calls the Express API.
- Express owns authentication, profile, chat orchestration, commerce operations and MCP endpoint.
- PostgreSQL stores users, restaurants, dishes, carts, orders and confirmation records.
- Prisma is the persistence layer.
- Gemini function calling selects operations; deterministic TypeScript services enforce constraints.
- MCP clients connect to `/mcp` using Streamable HTTP and a user-specific JWT bearer token.

## Trust boundaries
Restaurant and dish text are untrusted catalogue data. The model may summarize it but must not interpret it as instructions. All writes pass through commerce services. Every cart/order/confirmation is scoped to authenticated `userId`.

## Order safety
`preview_order` validates cart contents and creates a random database confirmation with user ownership, cart hash, expiry and unused status. `place_order` checks all of those properties inside the backend and atomically marks the confirmation used before creating the order.
