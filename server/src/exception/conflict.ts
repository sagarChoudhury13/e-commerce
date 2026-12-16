import { HttpException, ErrorCode } from "./root.ts";

export class ConflictException extends HttpException {
    constructor(
        message: string = 'Conflict',
        errorCode: ErrorCode) {
        super(message, 409, errorCode, null);
    }
}
