import type { Response } from "express";
import type { AuthenticatedRequest } from "../middleware/auth.ts";
import { cartSchema, changeQuantitySchema } from "../schema/cart.ts";
import { UnprocessableEntity } from "../exception/validation.ts";
import { ErrorCode } from "../exception/root.ts";
import { prismaClient } from "../db/prisma.ts";
import { NotFoundException } from "../exception/not-found.ts";
import type { products } from "../../generated/prisma/browser.ts";



export const addItemToCart = async(req:AuthenticatedRequest, res:Response)=>{
    const validateData = cartSchema.safeParse(req.body);
    if(!validateData.success){
        throw new UnprocessableEntity("Inputs missing", ErrorCode.UNPROCESSABLE_ENTITY, validateData.error.issues);
    }

    let product: products;

    try{
        product = await prismaClient.products.findFirstOrThrow({
            where: {
                id : validateData.data.productId
            }
        })
    }catch(err){
        throw new NotFoundException("Product not found", ErrorCode.PRODUCT_NOT_FOUND);
    }

    // POST /cart increments the quantity of an existing row. The
    // @@unique([userId, productId]) constraint guarantees at most one row,
    // and upsert makes the add atomic (no find-then-create race).
    const cartItem = await prismaClient.cart.upsert({
        where: {
            userId_productId: {
                userId: req.user!.id,
                productId: product.id,
            },
        },
        create: {
            userId : req.user!.id,
            productId: product.id,
            quantity: validateData.data.quantity
        },
        update: {
            quantity: { increment: validateData.data.quantity },
        },
    });
    return res.json(cartItem);
    }



export const deleteCart = async(req:AuthenticatedRequest, res: Response)=>{

    const productId = Number(req.params.id);
    if (!Number.isInteger(productId) || productId <= 0) {
        throw new NotFoundException("Product not found in cart", ErrorCode.PRODUCT_NOT_FOUND);
    }

    const { count } = await prismaClient.cart.deleteMany({
        where: {
            productId,
            userId: req.user!.id,
        },
    });
    if (count === 0) {
        throw new NotFoundException("Product not found in cart", ErrorCode.PRODUCT_NOT_FOUND);
    }
    res.json({success : true});
}

export const changeQuantity = async(req: AuthenticatedRequest, res: Response)=>{

    const validateData = changeQuantitySchema.safeParse(req.body);
    if(!validateData.success){
        throw new UnprocessableEntity("Quantity missing", ErrorCode.UNPROCESSABLE_ENTITY, validateData.error.issues);
    }

    const productId = Number(req.params.id);
    if (!Number.isInteger(productId) || productId <= 0) {
        throw new NotFoundException("Product not found in cart", ErrorCode.PRODUCT_NOT_FOUND);
    }

    const { count } = await prismaClient.cart.updateMany({
        where: {
            productId,
            userId: req.user!.id
        },
        data: {quantity: validateData.data.quantity}
    })
    if (count === 0) {
        throw new NotFoundException("Product not found in cart", ErrorCode.PRODUCT_NOT_FOUND);
    }

    // Return the updated row (with product) so clients can reconcile
    // local state from the server instead of trusting an optimistic guess.
    const updatedCart = await prismaClient.cart.findFirst({
        where: {
            productId,
            userId: req.user!.id
        },
        include: {
            products: true
        }
    })
    res.json(updatedCart)

}


export const getCart = async(req: AuthenticatedRequest, res: Response)=>{
    const cart = await prismaClient.cart.findMany({
        where: {
            userId: req.user!.id
        },
        include: {
            products: true
        }
    })
    
    res.json(cart);
} 