import {prismaClient} from "../db/prisma.ts";
import { NotFoundException } from "../exception/not-found.ts";
import { ErrorCode } from "../exception/root.ts";
import { UnprocessableEntity } from "../exception/validation.ts";
import type { AuthenticatedRequest } from "../middleware/auth.ts";
import type { Response } from "express";
import { addressSchema, changeRoleSchema, updateUserSchema } from "../schema/users.ts";
import type { address } from "../../generated/prisma/browser.ts";
import { BadRequestException } from "../exception/bad-request.ts";
import { publicUserSelect } from "../lib/publicUser.ts";
import { parsePagination } from "../lib/pagination.ts";
import { ConflictException } from "../exception/conflict.ts";


export const createAddress = async (req: AuthenticatedRequest, res: Response) => {
    const validate = addressSchema.safeParse(req.body);
    if (!validate.success) {
        throw new UnprocessableEntity("Invalid Address Request", ErrorCode.UNPROCESSABLE_ENTITY, validate.error.issues)
    }

    const address = await prismaClient.$transaction(async (tx) => {
            
            // 1. Check how many addresses the user already has
            const addressCount = await tx.address.count({
                where: {
                    userId: req.user!.id
                }
            });

            // 2. Create the new address
            const newAddress = await tx.address.create({
                data: {
                    ...validate.data,
                    userId: req.user!.id
                }
            });

            // 3. If this is their first address, set it as the default
            if (addressCount === 0) {
                
                // Assuming your User model has a defaultShippingAddress ID field:
                await tx.users.update({
                    where: { id: req.user!.id },
                    data: { defaultShippingAddress: newAddress.id } 
                });
            }

            return newAddress;
        });

    res.json(address);
}

export const deleteAddress = async (req: AuthenticatedRequest, res:Response)=>{

    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
        throw new NotFoundException('Address not found', ErrorCode.ADDRESS_NOT_FOUND);
    }

    const deletedAddress = await prismaClient.$transaction(async (tx) => {
        // Ownership is enforced in the query: another user's address is
        // indistinguishable from a nonexistent one (no existence leak).
        const existing = await tx.address.findFirst({ where: { id, userId: req.user!.id } });
        if (!existing) {
            throw new NotFoundException('Address not found', ErrorCode.ADDRESS_NOT_FOUND);
        }

        await tx.address.delete({ where: { id } });

        // Clear any default-address pointer that referenced this address,
        // otherwise checkout keeps pointing at a deleted row.
        const defaultUpdate: { defaultShippingAddress?: number | null; defaultBillingAddress?: number | null } = {};
        if (req.user!.defaultShippingAddress === id) {
            defaultUpdate.defaultShippingAddress = null;
        }
        if (req.user!.defaultBillingAddress === id) {
            defaultUpdate.defaultBillingAddress = null;
        }
        if (Object.keys(defaultUpdate).length > 0) {
            await tx.users.update({ where: { id: req.user!.id }, data: defaultUpdate });
        }

        return existing;
    });

    res.json(deletedAddress);

}

export const listAddress = async(req: AuthenticatedRequest, res: Response)=>{

    const addresses = await prismaClient.address.findMany({where: {userId: req.user!.id}});
    res.json(addresses);

}


export const updateDefaultAddress = async(req:AuthenticatedRequest, res: Response)=>{

        const validate = updateUserSchema.safeParse(req.body);
        if(!validate.success){
            console.log("ZOD ERRORS:", JSON.stringify(validate.error.issues, null, 2));
            throw new UnprocessableEntity("no address found", ErrorCode.UNPROCESSABLE_ENTITY, validate.error.issues);
        }
        let shippingAddress : address;
        let billingAddress : address;
        if(validate.data.defaultShippingAddress){
        try{
            shippingAddress = await prismaClient.address.findFirstOrThrow({
            where: {
                id: validate.data?.defaultShippingAddress!
            }
        })

        }catch(err:any){
            if (err?.code === "P2025") throw new NotFoundException("Address not found", ErrorCode.ADDRESS_NOT_FOUND);
            throw err;
        }
        if(shippingAddress.userId != req.user!.id){
            throw new BadRequestException("Address does not belong to user", ErrorCode.ADDRESS_DOES_NOT_BELONG);
        }
    }


    if(validate.data.defaultBillingAddress){
        try{
            billingAddress = await prismaClient.address.findFirstOrThrow({
            where: {
                id: validate.data?.defaultBillingAddress!
            }
        })
       
        }catch(err:any){
            if (err?.code === "P2025") throw new NotFoundException("Address not found", ErrorCode.ADDRESS_NOT_FOUND);
            throw err;
        }
         if(billingAddress.userId != req.user!.id){
            throw new BadRequestException("Address does not belong to user", ErrorCode.ADDRESS_DOES_NOT_BELONG);
        }
    }


    const updateUser = await prismaClient.users.update({
        where: {
            id: req.user!.id
        },
        data: validate.data,
        select: publicUserSelect
    })

    res.json(updateUser);
}

export const listUsers = async(req: AuthenticatedRequest, res: Response)=> {
    const { skip } = parsePagination(req.query, 10);
    const users = await prismaClient.users.findMany({
        skip,
        take: 10,
        select: publicUserSelect
    })
    res.json(users);
}

export const getUserById = async(req:AuthenticatedRequest, res:Response)=>{
    try{
        const user = await prismaClient.users.findFirstOrThrow(
            {
                where: {
                    id: Number(req.params.id)
                },
                select: {
                    ...publicUserSelect,
                    address: true
                }
            }
        )
         res.json(user);
    }catch(err:any){
        if (err?.code === "P2025") throw new NotFoundException("User not found", ErrorCode.USER_NOT_FOUND)
        throw err;
    }
}

export const changeUserRole = async(req:AuthenticatedRequest, res:Response)=>{

    const validateData = changeRoleSchema.safeParse(req.body);
    if(!validateData.success){
        throw new UnprocessableEntity("Input Invalid", ErrorCode.UNPROCESSABLE_ENTITY, validateData.error.issues)
    } 
    const targetId = Number(req.params.id);
    if (!Number.isInteger(targetId) || targetId <= 0) {
        throw new NotFoundException("User not found", ErrorCode.USER_NOT_FOUND)
    }

    const user = await prismaClient.$transaction(async (tx) => {
        const target = await tx.users.findFirst({ where: { id: targetId } });
        if (!target) {
            throw new NotFoundException("User not found", ErrorCode.USER_NOT_FOUND)
        }

        // Never demote the last remaining admin: that would lock every
        // admin route behind manual database surgery.
        if (target.role === "ADMIN" && validateData.data.role === "USER") {
            const adminCount = await tx.users.count({ where: { role: "ADMIN" } });
            if (adminCount <= 1) {
                throw new ConflictException("Cannot demote the last admin", ErrorCode.CONFLICT);
            }
        }

        return tx.users.update(
            {
                where: { id: targetId },
                data: {
                    role: validateData.data.role
                },
                select: publicUserSelect
            }
        );
    });
    res.json(user);
}
