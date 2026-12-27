import path from "node:path";
import "dotenv/config";
import express from "express";
import cors from "cors";
import { z } from "zod";

import { prisma } from "./db.js";
import {
  auth,
  AuthedRequest,
  checkPassword,
  hashPassword,
  signToken
} from "./auth.js";
import { handleMcp } from "./mcp.js";
import { runAgent } from "./agent.js";
import { viewCart, trackOrder } from "./commerce.js";

const app = express();
const diets = z.enum(["veg", "jain", "eggetarian", "nonveg"]);

const errorText = (e: unknown, fallback: string) =>
  e instanceof Error ? e.message : fallback;

// Middleware
app.use(cors({ origin: process.env.FRONTEND_ORIGIN || "http://localhost:5173" }));
app.use(express.json({ limit: "1mb" }));

// Health check
app.get("/health", (_req, res) => {
  res.json({ ok: true, name: "Twiggy Genie API" });
});

// Create test session
app.post("/api/eval/token", async (req, res) => {
  try {
    const body = z.object({
      diet: diets,
      allergens: z.array(z.string()).default([]),
      city: z.string().default("Hyderabad"),
      budget: z.number().int().positive().default(500)
    }).parse(req.body);

    const user = await prisma.user.create({
      data: {
        diet: body.diet,
        allergens: body.allergens,
        city: body.city,
        defaultBudget: body.budget
      }
    });

    res.json({
      token: signToken(user.id),
      user: {
        id: user.id,
        diet: user.diet,
        city: user.city,
        allergens: user.allergens,
        budget: user.defaultBudget
      }
    });
  } catch (e) {
    res.status(400).json({ error: errorText(e, "Invalid profile") });
  }
});

// User signup
app.post("/api/auth/signup", async (req, res) => {
  try {
    const b = z.object({
      email: z.string().email(),
      password: z.string().min(8),
      name: z.string().min(1),
      city: z.string(),
      diet: diets.default("veg"),
      allergens: z.array(z.string()).default([]),
      defaultBudget: z.number().int().positive().default(500)
    }).parse(req.body);

    const user = await prisma.user.create({
      data: {
        email: b.email,
        passwordHash: await hashPassword(b.password),
        name: b.name,
        city: b.city,
        diet: b.diet,
        allergens: b.allergens,
        defaultBudget: b.defaultBudget
      }
    });

    res.status(201).json({
      token: signToken(user.id),
      user: { id: user.id, name: user.name, email: user.email }
    });
  } catch (e) {
    res.status(400).json({ error: errorText(e, "Signup failed") });
  }
});

// User login
app.post("/api/auth/login", async (req, res) => {
  try {
    const b = z.object({
      email: z.string().email(),
      password: z.string()
    }).parse(req.body);

    const user = await prisma.user.findUnique({ where: { email: b.email } });

    if (!user?.passwordHash || !(await checkPassword(b.password, user.passwordHash))) {
      return res.status(401).json({ error: "Invalid credentials" });
    }

    res.json({
      token: signToken(user.id),
      user: { id: user.id, name: user.name, email: user.email }
    });
  } catch (e) {
    res.status(400).json({ error: errorText(e, "Login failed") });
  }
});

// Get user profile
app.get("/api/profile", auth, async (req: AuthedRequest, res) => {
  try {
    const user = await prisma.user.findUnique({ where: { id: req.userId } });
    res.json(user);
  } catch (e) {
    res.status(400).json({ error: errorText(e, "Could not fetch profile") });
  }
});

// Update user profile
app.patch("/api/profile", auth, async (req: AuthedRequest, res) => {
  try {
    const b = z.object({
      addressText: z.string().optional(),
      addressLat: z.number().optional(),
      addressLng: z.number().optional(),
      diet: diets.optional(),
      allergens: z.array(z.string()).optional(),
      city: z.string().optional(),
      defaultBudget: z.number().int().positive().optional()
    }).parse(req.body);

    const user = await prisma.user.update({ where: { id: req.userId }, data: b });
    res.json(user);
  } catch (e) {
    res.status(400).json({ error: errorText(e, "Invalid profile") });
  }
});

// View cart
app.get("/api/cart", auth, async (req: AuthedRequest, res) => {
  try {
    res.json(await viewCart(req.userId!));
  } catch (e) {
    res.status(400).json({ error: errorText(e, "Could not fetch cart") });
  }
});

// AI chat
app.post("/api/chat", auth, async (req: AuthedRequest, res) => {
  try {
    const b = z.object({
      message: z.string().min(1),
      history: z.array(z.any()).optional()
    }).parse(req.body);

    res.json(await runAgent(req.userId!, b.message, b.history || []));
  } catch (e) {
    res.status(400).json({ error: errorText(e, "Agent failed") });
  }
});

// Track order
app.get("/api/orders/:id", auth, async (req: AuthedRequest, res) => {
  try {
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    res.json(await trackOrder(req.userId!, id));
  } catch (e) {
    res.status(404).json({ error: errorText(e, "Order not found") });
  }
});

// MCP endpoints
app.post("/mcp", handleMcp);
app.get("/mcp", handleMcp);
app.delete("/mcp", handleMcp);

// Serve the built frontend
app.use(express.static(path.resolve(process.cwd(), "../frontend/dist")));

// Order status simulator: advances orders every 20 seconds.
setInterval(async () => {
  try {
    const transitions: Record<string, string> = {
      PLACED: "ACCEPTED",
      ACCEPTED: "PREPARING",
      PREPARING: "OUT_FOR_DELIVERY",
      OUT_FOR_DELIVERY: "DELIVERED"
    };

    const batch = await prisma.order.findMany({
      where: { status: { in: Object.keys(transitions) } },
      orderBy: { updatedAt: "asc" },
      take: 30
    });

    for (const order of batch) {
      if (Date.now() - order.updatedAt.getTime() >= 20000) {
        await prisma.order.update({
          where: { id: order.id },
          data: { status: transitions[order.status] }
        });
      }
    }
  } catch (e) {
    console.error("Simulator error:", e);
  }
}, 5000);

// Start server
const port = Number(process.env.PORT) || 4000;
app.listen(port, () => console.log(`Server running on port ${port}`));