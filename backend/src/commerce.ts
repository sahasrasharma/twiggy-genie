import { createHash } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { prisma } from "./db.js";

// Types come from the queries, so they always match your schema.
type User = Awaited<ReturnType<typeof getUser>>;
type Dish = NonNullable<Awaited<ReturnType<typeof prisma.dish.findUnique>>>;

type Restaurant = NonNullable<Awaited<ReturnType<typeof prisma.restaurant.findUnique>>>;

const MAX_ORDER_TOTAL = 2000;
const MAX_QUANTITY = 10;
const PREVIEW_MINUTES = 10;

// ---------- Guardrails ----------

const clean = (value: string) =>
  value.toLowerCase().replace(/[^a-z]/g, "").replace(/s$/, "");

// Allow-lists: an unrecognised vegType is rejected, not allowed.
const VEG = ["veg", "vegetarian", "vegan"];
const EGG = [...VEG, "egg", "eggetarian"];

function isEligible(dish: Dish, user: User) {
  const diet = clean(user.diet);
  const type = clean(dish.vegType);

  if (diet === "jain") {
    if (!dish.jainFriendly || !VEG.includes(type)) return false;
  } else if (diet === "eggetarian") {
    if (!EGG.includes(type)) return false;
  } else if (diet !== "nonveg" && !VEG.includes(type)) {
    return false;
  }

  const blocked = new Set(user.allergens.map(clean));
  return !dish.allergens.some((a: string) => blocked.has(clean(a)));
}

function getUser(userId: string) {
  return prisma.user.findUniqueOrThrow({ where: { id: userId } });
}

// ---------- Restaurants and menus ----------

export async function searchRestaurants(userId: string, args: any = {}) {
  const user = await getUser(userId);
  const city = String(args.city || user.city).trim();
  const cities = /^(bengaluru|bangalore)$/i.test(city)
    ? ["Bengaluru", "Bangalore"]
    : [city];

  const restaurants = await prisma.restaurant.findMany({
    where: {
      isOpen: true,
      OR: cities.map(c => ({ city: { equals: c, mode: "insensitive" as const } })),
      ...(args.cuisine
        ? { cuisine: { contains: String(args.cuisine), mode: "insensitive" as const } }
        : {})
    },
    include: { dishes: true },
    orderBy: { rating: "desc" }
  });

  const maxPrice = Math.min(
    Number(args.maxPrice) || user.defaultBudget,
    user.defaultBudget
  );

  const results = restaurants
    .flatMap((restaurant: Restaurant & { dishes: Dish[] }) => {
      const dishes = restaurant.dishes.filter(
        (d: Dish) =>
          isEligible(d, user) &&
          d.price <= maxPrice &&
          (!args.vegOnly || VEG.includes(clean(d.vegType))) &&
          (args.spiceLevel == null || d.spiceLevel <= args.spiceLevel) &&
          (!args.maxEta || d.prepMinutes <= args.maxEta)
      );
      if (!dishes.length) return [];

      return [{
        restaurant_id: restaurant.id,
        name: restaurant.name,
        city: restaurant.city,
        cuisine: restaurant.cuisine,
        rating: restaurant.rating,
        matchingDishes: dishes.length,
        // Preparation time only, not delivery time.
        fastestPrepMinutes: Math.min(...dishes.map((d: Dish) => d.prepMinutes))
      }];
    })
    .slice(0, 5);

  return { restaurants: results };
}

export async function getMenu(restaurantId: string, userId: string) {
  const user = await getUser(userId);
  const restaurant = await prisma.restaurant.findUnique({
    where: { id: String(restaurantId) },
    include: { dishes: { orderBy: { rating: "desc" } } }
  });

  if (!restaurant) throw new Error("Restaurant not found.");
  if (!restaurant.isOpen) throw new Error("This restaurant is closed.");

  return {
    restaurant_id: restaurant.id,
    name: restaurant.name,
    dishes: restaurant.dishes
      .filter((d: Dish) => isEligible(d, user))
      .map((d: Dish) => ({
        dish_id: d.id,
        name: d.name,
        price: d.price,
        spiceLevel: d.spiceLevel,
        prepMinutes: d.prepMinutes,
        rating: d.rating
      }))
  };
}

// ---------- Cart ----------

function loadCart(userId: string, db: Prisma.TransactionClient = prisma) {
  return db.cart.findUnique({
    where: { userId },
    include: {
      items: {
        include: { dish: { include: { restaurant: true } } },
        orderBy: { dishId: "asc" }
      }
    }
  });
}

type CartData = Awaited<ReturnType<typeof loadCart>>;

function summarise(cart: CartData) {
  const items = (cart?.items ?? []).map((i: { dishId: any; dish: { name: any; restaurant: { name: any; }; price: number; }; quantity: number; }) => ({
    dishId: i.dishId,
    name: i.dish.name,
    restaurant: i.dish.restaurant.name,
    quantity: i.quantity,
    unitPrice: i.dish.price,
    lineTotal: i.dish.price * i.quantity
  }));

  return { items, total: items.reduce((sum: any, i: { lineTotal: any; }) => sum + i.lineTotal, 0) };
}

export async function viewCart(userId: string) {
  return summarise(await loadCart(userId));
}

export async function addToCart(userId: string, dishId: string, quantity: number) {
  const qty = Number(quantity);
  if (!Number.isInteger(qty) || qty < 1 || qty > MAX_QUANTITY) {
    throw new Error(`Quantity must be from 1 to ${MAX_QUANTITY}.`);
  }

  const user = await getUser(userId);
  const dish = await prisma.dish.findUnique({
    where: { id: String(dishId) },
    include: { restaurant: true }
  });

  if (!dish) throw new Error("Dish not found.");
  if (!dish.restaurant.isOpen) throw new Error("This restaurant is closed.");
  if (!isEligible(dish, user)) {
    throw new Error("This dish does not match your diet or allergies.");
  }

  const cart = await prisma.cart.upsert({
    where: { userId },
    create: { userId },
    update: {}
  });
  const current = await loadCart(userId);
  const items = current?.items ?? [];

  if (items.some((i: { dish: { restaurantId: any; }; }) => i.dish.restaurantId !== dish.restaurantId)) {
    throw new Error("Your cart has items from another restaurant. Order or clear them first.");
  }

  const existing = items.find((i: { dishId: any; }) => i.dishId === dish.id)?.quantity ?? 0;
  if (existing + qty > MAX_QUANTITY) {
    throw new Error(`You can have at most ${MAX_QUANTITY} of one dish.`);
  }
  if (summarise(current).total + dish.price * qty > user.defaultBudget) {
    throw new Error(`This would exceed your ₹${user.defaultBudget} budget.`);
  }

  await prisma.cartItem.upsert({
    where: { cartId_dishId: { cartId: cart.id, dishId: dish.id } },
    create: { cartId: cart.id, dishId: dish.id, quantity: qty },
    update: { quantity: { increment: qty } }
  });

  return viewCart(userId);
}

// ---------- Preview and order ----------

// Throws if the cart can no longer be ordered.
function validate(cart: CartData, user: User) {
  if (!cart || !cart.items.length) throw new Error("Your cart is empty.");

  for (const { dish } of cart.items) {
    if (!dish.restaurant.isOpen) throw new Error("The restaurant is now closed.");
    if (!isEligible(dish, user)) {
      throw new Error(`${dish.name} does not match your diet or allergies.`);
    }
  }

  const { total } = summarise(cart);
  const limit = Math.min(user.defaultBudget, MAX_ORDER_TOTAL);
  if (total > limit) throw new Error(`Total ₹${total} exceeds the ₹${limit} limit.`);
  return cart;
}

// Changes if any dish, quantity or price changes.
function hashCart(cart: NonNullable<CartData>) {
  const text = cart.items
    .map((i: { dishId: any; quantity: any; dish: { price: any; }; }) => `${i.dishId}:${i.quantity}:${i.dish.price}`)
    .join("|");
  return createHash("sha256").update(text).digest("hex");
}

export async function previewOrder(userId: string) {
  const user = await getUser(userId);
  const cart = validate(await loadCart(userId), user);

  const confirmation = await prisma.confirmation.create({
    data: {
      userId,
      cartHash: hashCart(cart),
      expiresAt: new Date(Date.now() + PREVIEW_MINUTES * 60_000)
    }
  });

  return {
    ...summarise(cart),
    deliveryAddress: user.addressText,
    confirmation_id: confirmation.id,
    expiresAt: confirmation.expiresAt
  };
}

export async function placeOrder(userId: string, confirmationId: string) {
  const user = await getUser(userId);

  return prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    // Claim the preview first so it cannot be used twice.
    const claimed = await tx.confirmation.updateMany({
      where: { id: confirmationId, userId, usedAt: null, expiresAt: { gt: new Date() } },
      data: { usedAt: new Date() }
    });
    if (claimed.count !== 1) {
      throw new Error("Preview expired or already used. Preview your cart again.");
    }

    const confirmation = await tx.confirmation.findUniqueOrThrow({
      where: { id: confirmationId }
    });
    const cart = validate(await loadCart(userId, tx), user);

    if (hashCart(cart) !== confirmation.cartHash) {
      throw new Error("Your cart changed. Preview it again before ordering.");
    }

    const order = await tx.order.create({
      data: {
        userId,
        total: summarise(cart).total,
        deliveryAddress: user.addressText,
        items: {
          create: cart.items.map((i: { dishId: any; quantity: any; dish: { price: any; }; }) => ({
            dishId: i.dishId,
            quantity: i.quantity,
            unitPrice: i.dish.price
          }))
        }
      }
    });

    await tx.cartItem.deleteMany({ where: { cartId: cart.id } });

    return { order_id: order.id, status: order.status, total: order.total };
  });
}

// ---------- Tracking and cancellation ----------

export async function trackOrder(userId: string, orderId: string) {
  const order = await prisma.order.findFirst({
    where: { id: String(orderId), userId },
    include: { items: { include: { dish: true } } }
  });
  if (!order) throw new Error("Order not found.");

  return {
    order_id: order.id,
    status: order.status,
    total: order.total,
    createdAt: order.createdAt,
    items: order.items.map((i: { dish: { name: any; }; quantity: any; }) => ({ name: i.dish.name, quantity: i.quantity }))
  };
}

export async function cancelOrder(userId: string, orderId: string) {
  const result = await prisma.order.updateMany({
    where: { id: String(orderId), userId, status: "PLACED" },
    data: { status: "CANCELLED" }
  });
  if (result.count !== 1) {
    throw new Error("Order not found or can no longer be cancelled.");
  }
  return { order_id: orderId, status: "CANCELLED" };
}