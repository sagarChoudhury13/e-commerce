import type {Response, Request, NextFunction} from "express";
import type { AuthenticatedRequest } from "../middleware/auth.ts";
import {prismaClient} from "../db/prisma.ts";
import bcrypt from "bcrypt";
import jwt from 'jsonwebtoken';
import { randomUUID } from "node:crypto";
import { JWT_SECRET } from "../secrets.ts";
import { BadRequestException } from "../exception/bad-request.ts";
import { ErrorCode } from "../exception/root.ts";
import { signUpSchema, loginSchema } from "../schema/users.ts";
import { UnprocessableEntity } from "../exception/validation.ts";
import { UnauthorizedException } from "../exception/unauthorized.ts";

// Compared against when the account does not exist, so login timing and
// the error response do not reveal whether an email is registered.
const DUMMY_HASH = bcrypt.hashSync(randomUUID(), 10);

export const signUp = async (req:Request , res:Response,  next:NextFunction) => {
    const input = signUpSchema.safeParse(req.body);
    if(!input.success){
        throw new UnprocessableEntity("Invalid input", ErrorCode.UNPROCESSABLE_ENTITY, input.error.issues);
    }
    const {email, password, name} = input.data;

    let user = await prismaClient.users.findFirst({where: {email: { equals: email, mode: "insensitive" }}});
    if(user){
      throw new BadRequestException("User already exists", ErrorCode.USER_ALREADY_EXISTS);
    }
    try {
        user = await prismaClient.users.create({
            data:{name,
                email,
                password : await bcrypt.hash(password, 10)
            }
        })
    } catch (err: any) {
        // Lost the race against a concurrent signup with the same email.
        if (err?.code === "P2002") {
            throw new BadRequestException("User already exists", ErrorCode.USER_ALREADY_EXISTS);
        }
        throw err;
    }

    const token = jwt.sign({
        userId: user!.id
    },JWT_SECRET,{ expiresIn: "7d", algorithm: "HS256" } )


    res.status(201).json({
      message: "Account created successfully",
      token: token,
      user: { id: user.id, name: user.name, email: user.email }
    })
}


export const login = async (req:Request , res:Response, next: NextFunction) => {
    const input = loginSchema.safeParse(req.body);
    if(!input.success){
        throw new UnprocessableEntity("Invalid input", ErrorCode.UNPROCESSABLE_ENTITY, input.error.issues);
    }
    const {email, password} = input.data;

    const user = await prismaClient.users.findFirst({where: {email: { equals: email, mode: "insensitive" }}});
    const passwordMatches = await bcrypt.compare(password, user?.password ?? DUMMY_HASH);
    if(!user || !passwordMatches){
        throw new UnauthorizedException("Invalid credentials", ErrorCode.UNAUTHORIZED);
    }

    const token = jwt.sign({
        userId: user!.id
    },JWT_SECRET, { expiresIn: "7d", algorithm: "HS256" })

    res.json({
  message: "Login successful",
  token: token,
  user: { id: user.id, email: user.email, name: user.name }
});
}



export const me = async (req: AuthenticatedRequest, res: Response , next: NextFunction) => {

    res.json(req.user)
}
