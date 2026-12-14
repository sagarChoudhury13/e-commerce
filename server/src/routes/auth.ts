import { Router } from "express";
import { signUp, login, me } from "../controller/auth.ts";
import { errorHandler } from "../controller/error-wrapper.ts";
import { authMiddleware } from "../middleware/auth.ts";
import { rateLimit } from "express-rate-limit";

const router = Router();

const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 10,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
        success: false,
        message: "Too many login attempts. Please try again later.",
        errorCode: 106,
    },
});

const signUpLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,
    limit: 5,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
        success: false,
        message: "Too many signup attempts. Please try again later.",
        errorCode: 106,
    },
});

router.post('/signup', signUpLimiter, errorHandler(signUp));
router.post('/login', loginLimiter, errorHandler(login));
router.get('/me', [authMiddleware], errorHandler(me))

export default router;
