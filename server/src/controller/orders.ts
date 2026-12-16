// 1. to create a transaction
// 2. to list all the cart items and proceed if cart is not empty
// 3. calculate the total amount
// 4. fetch address of user
// 5. to define computed field for formatted address on address module
// 6. we will create a order and order productsorder products
// 7. create event

import type { Response } from "express";
import type { AuthenticatedRequest } from "../middleware/auth";
import { prismaClient } from "../db/prisma.ts";
import { NotFoundException } from "../exception/not-found.ts";
import { ErrorCode } from "../exception/root.ts";
import { BadRequestException } from "../exception/bad-request.ts";
import { Prisma } from "../../generated/prisma/client.ts";
import { z } from "zod";
import { UnprocessableEntity } from "../exception/validation.ts";
import { ConflictException } from "../exception/conflict.ts";
import { parsePagination } from "../lib/pagination.ts";

const ORDER_STATUSES = ["PENDING", "PROCESSING", "SHIPPED", "DELIVERED", "CANCELLED"] as const;
type OrderStatus = (typeof ORDER_STATUSES)[number];
const orderStatusSchema = z.enum(ORDER_STATUSES);

// Allowed status transitions. DELIVERED and CANCELLED are terminal;
// SHIPPED cannot go back to CANCELLED (goods are with the courier).
const ALLOWED_TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
    PENDING: ["PROCESSING", "CANCELLED"],
    PROCESSING: ["SHIPPED", "CANCELLED"],
    SHIPPED: ["DELIVERED"],
    DELIVERED: [],
    CANCELLED: [],
};

// Atomically move an order to `to` (optionally scoped to its owner) and
// record the event. The status precondition in the UPDATE's WHERE makes
// concurrent transitions safe: the loser gets a 409 instead of silently
// overwriting the winner.
// Minimal structural transaction client: the $extends-wrapped prismaClient
// used across this codebase is not assignable to Prisma.TransactionClient,
// and the helper only needs these delegates.
interface OrderTx {
    order: {
        findFirst: (args: any) => Promise<any>;
        updateMany: (args: any) => Promise<{ count: number }>;
        findFirstOrThrow: (args: any) => Promise<any>;
    };
    orderEvent: {
        create: (args: any) => Promise<any>;
    };
}

async function transitionOrder(
    tx: OrderTx,
    orderId: number,
    to: OrderStatus,
    userId?: number,
) {
    const existing = await tx.order.findFirst({
        where: { id: orderId, ...(userId !== undefined ? { userId } : {}) },
    });
    if (!existing) {
        throw new NotFoundException("Order not found or access denied", ErrorCode.ORDER_NOT_FOUND);
    }

    if (existing.status === to) {
        if (to === "CANCELLED") {
            throw new BadRequestException("Order is already cancelled", ErrorCode.ORDER_ALREADY_CANCELLED);
        }
        throw new ConflictException(`Order is already ${to}`, ErrorCode.CONFLICT);
    }

    if (!ALLOWED_TRANSITIONS[existing.status as OrderStatus].includes(to)) {
        throw new ConflictException(`Cannot transition order from ${existing.status} to ${to}`, ErrorCode.CONFLICT);
    }

    const { count } = await tx.order.updateMany({
        where: { id: orderId, status: existing.status },
        data: { status: to },
    });
    if (count === 0) {
        throw new ConflictException("Order status changed concurrently; please retry", ErrorCode.CONFLICT);
    }

    const order = await tx.order.findFirstOrThrow({ where: { id: orderId } });
    await tx.orderEvent.create({ data: { orderId, status: to } });
    return order;
}

export const createOrder = async (req: AuthenticatedRequest, res: Response) => {
    const idempotencyKey = typeof req.body?.idempotencyKey === "string" && req.body.idempotencyKey.length > 0
        ? req.body.idempotencyKey
        : null;

    const findByIdempotencyKey = async () => {
        if (!idempotencyKey) return null;
        const order = await prismaClient.order.findFirst({
            where: { idempotencyKey, userId: req.user!.id },
            include: { orderEvent: true },
        });
        return order ? { order, orderEvent: order.orderEvent[0] ?? null } : null;
    };

    const existing = await findByIdempotencyKey();
    if (existing) {
        return res.json(existing);
    }

    const runTransaction = () =>
        prismaClient.$transaction(async (tx) => {
        if (idempotencyKey) {
            const replay = await tx.order.findFirst({
                where: { idempotencyKey, userId: req.user!.id },
                include: { orderEvent: true },
            });
            if (replay) return { order: replay, orderEvent: replay.orderEvent[0] ?? null };
        }

        const cartItems = await tx.cart.findMany({
            where: {
                userId: req.user!.id
            },
            include: {
                products: true
            }
        })

        if (cartItems.length === 0) {
            throw new BadRequestException("Cart is empty.", ErrorCode.CART_EMPTY)
        }

        const MRP = cartItems.reduce(
            (acc, curr) => acc.plus(curr.products.price.times(curr.quantity)),
            new Prisma.Decimal(0)
        )

        const totalAmount = MRP.gt(500) ? MRP : MRP.plus(50)
        
        if (req.user!.defaultShippingAddress === null) {
            throw new NotFoundException(
                "Default shipping address not set or not found",
                ErrorCode.ADDRESS_NOT_FOUND
            );
        }

        const address = await tx.address.findFirst({
            where: {
                id: req.user!.defaultShippingAddress,
                userId: req.user!.id
            }
        })

        if (!address) {
            throw new NotFoundException(
                "Default shipping address not set or not found",
                ErrorCode.ADDRESS_NOT_FOUND
            );
        }
        const order = await tx.order.create({
            data: {
                userId: req.user!.id,
                netAmount: totalAmount,
                address: address?.formattedAddress,
                ...(idempotencyKey ? { idempotencyKey } : {}),
                orderProduct: {
                    create: cartItems.map(cart => {
                        return {
                            productId: cart.productId,
                            quantity: cart.quantity
                        }
                    })
                }
            }
        })
        const orderEvent = await tx.orderEvent.create({
            data: {
                orderId: order.id
            }
        })
        await tx.cart.deleteMany({
            where: {
                userId: req.user!.id
            }
        })
        return { order, orderEvent }
        }, { isolationLevel: "Serializable" });

    let attempts = 0;
    while (true) {
        try {
            const result = await runTransaction();
            return res.status(201).json(result);
        } catch (err: any) {
            // A concurrent duplicate submit either won the unique
            // idempotencyKey (P2002) or caused a serialization conflict
            // (P2034). Replay the winning order instead of duplicating it.
            if (idempotencyKey && (err?.code === "P2002" || err?.code === "P2034")) {
                const replay = await findByIdempotencyKey();
                if (replay) return res.json(replay);
            }
            if (err?.code === "P2034" && ++attempts <= 3) {
                continue;
            }
            throw err;
        }
    }
}


export const listOrders = async(req: AuthenticatedRequest, res: Response) =>{

    const orders = await prismaClient.order.findMany({
        where: {
            userId: req.user!.id
        },
        include: {
                // Nested product details so the UI can render names/prices.
                orderProduct: { include: { products: true } },
                orderEvent: true
            },
            orderBy : {createdAt: "desc"}
    })
    res.json(orders)
}

export const cancelOrder = async (req: AuthenticatedRequest, res: Response) => {
  const orderId = Number(req.params.id);
  if (!Number.isInteger(orderId) || orderId <= 0) {
    throw new NotFoundException("Order not found or access denied", ErrorCode.ORDER_NOT_FOUND);
  }

  // transitionOrder enforces ownership and that only PENDING/PROCESSING
  // orders can be cancelled (SHIPPED/DELIVERED -> 409).
  const updatedOrder = await prismaClient.$transaction(async (tx) =>
    transitionOrder(tx, orderId, "CANCELLED", req.user!.id)
  );
  return res.json(updatedOrder);
};

export const getOrderById = async(req:AuthenticatedRequest, res: Response)=> {
    try{
        const order = await prismaClient.order.findFirstOrThrow({
            where: {
                id: Number(req.params.id),
                userId: req.user!.id
            },
            include: {
                orderProduct: { include: { products: true } },
                orderEvent: true
            }
        })

    res.json(order)
    }catch(err:any){
        if (err?.code === "P2025") throw new NotFoundException("No order of this id", ErrorCode.ORDER_NOT_FOUND)
        throw err;
    }
}

export const listAllOrdersByStatus = async(req:AuthenticatedRequest, res: Response)=>{
    const validated = orderStatusSchema.safeParse(req.params.status);
    if (!validated.success) {
        throw new UnprocessableEntity("Invalid status", ErrorCode.UNPROCESSABLE_ENTITY, validated.error.issues);
    }

    const { skip } = parsePagination(req.query, 5);
    const where = { status: validated.data };

    const [count, orders] = await Promise.all([
        prismaClient.order.count({ where }),
        prismaClient.order.findMany({
            where,
            skip,
            take: 5,
            orderBy: { createdAt: "desc" },
            include: {
                orderProduct: { include: { products: true } },
                orderEvent: true,
            },
        }),
    ]);

    res.json({ count, data: orders });
}

export const changeStatus = async(req: AuthenticatedRequest, res: Response) => {
    const orderId = Number(req.params.id);
    if (!Number.isInteger(orderId) || orderId <= 0) {
        throw new NotFoundException("No order of this id", ErrorCode.ORDER_NOT_FOUND);
    }

    const validated = orderStatusSchema.safeParse(req.body?.status);
    if (!validated.success) {
        throw new UnprocessableEntity("Invalid order status", ErrorCode.UNPROCESSABLE_ENTITY, validated.error.issues);
    }

    // transitionOrder enforces the allowed-transition map and records the
    // event atomically; invalid transitions surface as 409, missing
    // orders as 404.
    const updatedOrder = await prismaClient.$transaction(async (tx) =>
        transitionOrder(tx, orderId, validated.data)
    );
    res.json(updatedOrder);
}

export const listUserOrders = async(req: AuthenticatedRequest, res: Response)=> {
    const userId = Number(req.params.userId);
    if (!Number.isInteger(userId) || userId <= 0) {
        throw new UnprocessableEntity("Invalid user id", ErrorCode.UNPROCESSABLE_ENTITY, []);
    }

    const where: { userId: number; status?: OrderStatus } = { userId };
    if (req.query.status !== undefined) {
        const validated = orderStatusSchema.safeParse(req.query.status);
        if (!validated.success) {
            throw new UnprocessableEntity("Invalid status", ErrorCode.UNPROCESSABLE_ENTITY, validated.error.issues);
        }
        where.status = validated.data;
    }

    const { skip } = parsePagination(req.query, 5);

    const [count, orders] = await Promise.all([
        prismaClient.order.count({ where }),
        prismaClient.order.findMany({
            where,
            skip,
            take: 5,
            orderBy: { createdAt: "desc" },
            include: {
                orderProduct: { include: { products: true } },
                orderEvent: true,
            },
        }),
    ]);

    res.json({ count, data: orders });
}