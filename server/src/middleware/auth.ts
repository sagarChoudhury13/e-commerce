import type { Request, Response, NextFunction } from "express";
import { UnauthorizedException } from "../exception/unauthorized.ts";
import { ErrorCode } from "../exception/root.ts";
import jwt from "jsonwebtoken";
import { JWT_SECRET } from "../secrets.ts";
import { prismaClient } from "../db/prisma.ts";
import { publicUserSelect } from "../lib/publicUser.ts";
import type { PublicUser } from "../lib/publicUser.ts";

export interface AuthenticatedRequest extends Request {
    // Populated by authMiddleware; every controller using this type runs
    // behind it, hence the non-null assertions at the use sites.
    user?: PublicUser
}

export const authMiddleware = async(req: AuthenticatedRequest, res: Response, next: NextFunction) => {

    try{
    const authHeader = req.headers.authorization;
    if(!authHeader){
        throw new UnauthorizedException("Unauthorized, No authentication token provided.", ErrorCode.UNAUTHORIZED);
    }
    // verify token 
    const token = authHeader.startsWith("Bearer ")
      ? authHeader.split(" ")[1]
      : authHeader;
    const decoded = jwt.verify(token!, JWT_SECRET, { algorithms: ["HS256"] }) as { userId: number };
    const user = await prismaClient.users.findUnique({where : {id: decoded.userId }, select: publicUserSelect})
    if(!user){
        throw new UnauthorizedException('Unauthorized, No user found', ErrorCode.UNAUTHORIZED)
    }
    req.user = user

    next();

    }catch(err: any){
        if (err instanceof UnauthorizedException) {
            return next(err);
        }
        if (err instanceof jwt.JsonWebTokenError) {
            return next(new UnauthorizedException('Unauthorized', ErrorCode.UNAUTHORIZED));
        }
        // Infra errors (e.g. DB down) are not auth failures: pass through
        // to the error middleware instead of masking them as 401.
        return next(err);
    }
}