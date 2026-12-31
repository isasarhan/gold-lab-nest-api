import { Injectable, NestMiddleware, UnauthorizedException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Response } from "express";
import * as jwt from 'jsonwebtoken'
import { IToken, RequestWithUser } from "../types/request-with-user";
import { UserService } from "src/modules/user/user.service";
import { setContext } from "../logging/request-context";


@Injectable()
export class AuthMiddleware implements NestMiddleware {
    constructor(private configService: ConfigService, private usersService: UserService) { }

    async use(req: RequestWithUser, res: Response, next: (error?: any) => void) {
        if (!req.headers.authorization || !req.headers.authorization.startsWith('Bearer'))
            throw new UnauthorizedException('No token provided');

        const token = req.headers.authorization?.split(" ")[1]
        const jwtSecret = this.configService.get<string>('jwtSecret')

        if (!jwtSecret)
            throw new Error('JWT_SECRET is not set in the environment variables');

        let decoded: IToken
        try {
            decoded = jwt.verify(token, jwtSecret) as IToken
        } catch (e) {
            // Bad/expired token. Anything else (e.g. the DB being down) must surface as a 500.
            throw new UnauthorizedException(e instanceof jwt.JsonWebTokenError ? e.message : 'Invalid token')
        }

        const user = await this.usersService.findById(decoded?.userId)
        // Checked on every request, so deleting a user or removing their approval ends their access at once.
        if (!user?.isApproved)
            throw new UnauthorizedException('Account not found or not approved')

        req.user = user
        setContext({ userId: user._id.toString(), userRole: user.role })
        next()
    }

}