// 1. to create a transaction
// 2. to list all the cart items and proceed if cart is not empty
// 3. calculate the total amount
// 4. fetch address of user
// 5. to define computed field for formatted address on address module
// 6. we will create a order and order productsorder products
// 7. create event

import type { Response } from "express";
import type { AuthenticatedRequest } from "../middleware/auth";
import { prismaClient } from "../index.ts";
import { NotFoundException } from "../exception/not-found.ts";
import { ErrorCode } from "../exception/root.ts";
import { BadRequestException } from "../exception/bad-request.ts";
import { Prisma } from "../../generated/prisma/client.ts";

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
                orderProduct: true,
                orderEvent: true
            },
            orderBy : {createdAt: "desc"}            
    })
    res.json(orders?orders:"NO orders")
}

export const cancelOrder = async (req: AuthenticatedRequest, res: Response) => {
  const orderId = Number(req.params.id);
  const userId = req.user!.id;

  const updatedOrder = await prismaClient.$transaction(async (tx) => {
    
    const existingOrder = await tx.order.findFirst({
      where: {
        id: orderId,
        userId: userId,
      },
    });

    if (!existingOrder) {
      throw new NotFoundException("Order not found or access denied", ErrorCode.ORDER_NOT_FOUND);
    }

    if (existingOrder.status === "CANCELLED") {
      throw new BadRequestException("Order is already cancelled", ErrorCode.ORDER_ALREADY_CANCELLED);
    }

    const order = await tx.order.update({
      where: { id: orderId },
      data: { status: "CANCELLED" },
    });

    await tx.orderEvent.create({
      data: {
        orderId: order.id,
        status: "CANCELLED",
      },
    });

    return order;
  });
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
                orderProduct: true,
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
    let whereClause = {}
    const status = req.params.status
    if(status){
        whereClause = {
            status
        }
    }
    try{
        const orders = await prismaClient.order.findMany({
            where: whereClause,
            skip : Number(req.query.skip) || 0,
            take: 5
        })
    }catch(err:any){
        throw new NotFoundException(`No orders found by status: ${status}`, ErrorCode.ORDER_NOT_FOUND);
    }
}

export const changeStatus = async(req: AuthenticatedRequest, res: Response) => {
    // Optional but recommended: Validate req.body.status with Zod here first!
    try {
        // 1. Await the result of the entire transaction
        const updatedOrder = await prismaClient.$transaction(async (tx) => {
            
            const order = await tx.order.update({
                where: {
                    id: Number(req.params.id)
                },
                data: {
                    status: req.body.status
                }
            });

            await tx.orderEvent.create({
                data: {
                    orderId: order.id, // Safer to use the ID from the successfully updated order
                    status: req.body.status
                }
            });

            // 2. Return the data out of the transaction wrapper
            return order; 
        });
        
        // 3. Send the response OUTSIDE the transaction
        res.json(updatedOrder);
   
    } catch (err: any) {
        // 💡 ADD THIS LOG: This will print the EXACT reason Prisma is crashing
        console.error("🔥 PRISMA TRANSACTION ERROR:", err);
        
        throw new NotFoundException("No order of this id", ErrorCode.ORDER_NOT_FOUND)
    }
}

export const listUserOrders = async(req: AuthenticatedRequest, res: Response)=> {
    let whereClause: any = {userId: Number(req.params.id)}
    const status = req.params.status
    if(status){
        whereClause = {
            ...whereClause,
            status
        }
    }
    try{
        const orders = await prismaClient.order.findMany({
            where: whereClause,
            skip : Number(req.query.skip) || 0,
            take: 5,
        })
    }catch(err:any){
        throw new NotFoundException('No orders found by userId', ErrorCode.ORDER_NOT_FOUND);
    }
}