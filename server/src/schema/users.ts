import {z} from "zod";

export const signUpSchema = z.object({
    name: z.string().min(2).max(100),
    email: z.string().trim().toLowerCase().email(),
    // max(72): bcrypt silently truncates beyond 72 bytes.
    password: z.string().min(8).max(72)
})

export const loginSchema = z.object({
    email: z.string().trim().toLowerCase().email(),
    // min(1): login must not enforce signup policy on existing accounts.
    password: z.string().min(1).max(200)
})


export const addressSchema = z.object({
    lineOne: z.string(),
    lineTwo: z.string().nullable(),
    city: z.string(),
    pincode: z.string().length(6),
    country: z.string(),
})

export const updateUserSchema = z.object({
    name: z.string().optional(),
    defaultShippingAddress: z.coerce.number().optional(),
    defaultBillingAddress: z.coerce.number().optional()
})

export const changeRoleSchema = z.object({
    // This strictly limits the input to only these exact strings
    role: z.enum(["ADMIN", "USER"]) 
})
