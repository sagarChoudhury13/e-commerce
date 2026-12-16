import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../../generated/prisma/client.ts";
import { Pool } from "pg";
import { DATABASE_URL } from "../secrets.ts";

const pool = new Pool({ connectionString: DATABASE_URL });
const adapter = new PrismaPg(pool);

export const prismaClient = new PrismaClient({ adapter }).$extends({
  result: {
    address: {
      formattedAddress: {
        needs: {
          lineOne: true,
          lineTwo: true,
          city: true,
          country: true,
          pincode: true,
        },

        compute(address) {
          const parts = [
            address.lineOne,
            address.lineTwo,
            address.city,
            address.country,
            address.pincode,
          ].filter(Boolean);

          return parts.join(', ');
        },
      },
    },
  },
});

// $disconnect() alone does not close an externally-owned pg Pool, which
// would keep the process alive; end both.
export async function disconnectDb(): Promise<void> {
  await prismaClient.$disconnect();
  await pool.end();
}
