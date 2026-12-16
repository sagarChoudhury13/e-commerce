import type { Request, Response, NextFunction } from "express"
import {prismaClient} from "../db/prisma.ts";
import { productSchema, updateProductSchema } from "../schema/products.ts";
import { UnprocessableEntity } from "../exception/validation.ts";
import { NotFoundException } from "../exception/not-found.ts";
import { ErrorCode } from "../exception/root.ts";
import type { AuthenticatedRequest } from "../middleware/auth.ts";
import cloudinary from '../config/cloudinary.ts';
import { extractCloudinaryPublicId } from "../middleware/upload.ts";
import { ImageFileInvalid } from "../exception/image-invalid.ts";
import { BadRequestException } from "../exception/bad-request.ts";
import { ConflictException } from "../exception/conflict.ts";
import { parsePagination } from "../lib/pagination.ts";



export const createProduct = async (req: Request, res: Response) => {

  const response = productSchema.safeParse(req.body);
  if(!response.success){
    throw new UnprocessableEntity("req validate fail", ErrorCode.UNPROCESSABLE_ENTITY, response.error.issues);
  }

  // 1. Ensure a file was actually uploaded
  if (!req.file) {
    throw new BadRequestException("Product image is required", ErrorCode.IMAGE_FILE_INVALID);
  }

  const { name, price, description, tags } = response.data;

  // 2. Upload the file buffer to Cloudinary (awaited in the handler body,
  // so failures are handled here instead of becoming an unhandled
  // rejection inside the upload callback).
  const uploaded = await new Promise<{ secure_url: string; public_id: string }>((resolve, reject) => {
    const uploadStream = cloudinary.uploader.upload_stream(
      { folder: "ecommerce_products" },
      (error, result) => {
        if (error) return reject(error);
        if (!result) return reject(new Error("Upload failed"));
        resolve({ secure_url: result.secure_url, public_id: result.public_id });
      }
    );
    uploadStream.end(req.file!.buffer);
  });

  // 3. Save the product with the Cloudinary URL to the database. Tags are
  // stored as a comma-joined string (the column type), matching update.
  try {
    const newProduct = await prismaClient.products.create({
      data: {
        name,
        price,
        tags: Array.isArray(tags) ? tags.join(",") : tags,
        description,
        image_url: uploaded.secure_url,
      }
    });
    return res.status(201).json(newProduct);
  } catch (err) {
    // Don't orphan the just-uploaded image on a database failure.
    await cloudinary.uploader.destroy(uploaded.public_id).catch(() => {});
    throw err;
  }
};

export const updateProduct = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const productId = Number(req.params.id);

    // 1. Fetch the existing product
    const existingProduct = await prismaClient.products.findUnique({
      where: { id: productId }
    });

    if (!existingProduct) {
      throw new NotFoundException("Product Unavailable", ErrorCode.PRODUCT_NOT_FOUND);
    }

    // 2. Validate the body against an allowlist schema. Unknown keys
    // (id, createdAt, image_url, ...) are stripped by Zod, so only
    // name/description/price/tags can ever reach Prisma from the client.
    const validated = updateProductSchema.safeParse(req.body);
    if (!validated.success) {
      throw new UnprocessableEntity("Invalid product update", ErrorCode.UNPROCESSABLE_ENTITY, validated.error.issues);
    }
    if (!req.file && Object.keys(validated.data).length === 0) {
      throw new UnprocessableEntity("No valid fields to update", ErrorCode.UNPROCESSABLE_ENTITY, []);
    }

    const { tags, ...rest } = validated.data;
    const updatedData: { name?: string; description?: string; price?: number; tags?: string; image_url?: string } = {
      ...rest,
      ...(tags !== undefined ? { tags: Array.isArray(tags) ? tags.join(",") : tags } : {}),
    };

    // 2. Handle new image upload if one was provided using a Promise
    if (req.file) {
      const uploadedUrl = await new Promise<string>((resolve, reject) => {
        const uploadStream = cloudinary.uploader.upload_stream(
          { folder: "ecommerce_products" },
          (error, result) => {
            // Reject the promise instead of throwing blindly
            if (error) return reject(error); 
            if (!result) return reject(new Error("Upload failed"));
            
            resolve(result.secure_url);
          }
        );

        // Crucial: You must end the stream with the Multer file buffer
        uploadStream.end(req.file!.buffer);
      });

      // Assign the successfully resolved URL to your data
      updatedData.image_url = uploadedUrl;
    }

    // 3. Update the database (This now runs whether there was an image or not)
    const updatedProduct = await prismaClient.products.update({
      where: { id: productId },
      data: updatedData,
    });
    
    res.json(updatedProduct);

  } catch (err: any) {
    // Passing to next(err) allows your errorHandler wrapper to process it
    // instead of crashing the Node server.
    next(err); 
  }
};

export const deleteProduct = async (req: Request, res: Response) => {
  const productId = Number(req.params.id);
  if (!Number.isInteger(productId) || productId <= 0) {
    throw new NotFoundException("Product Unavailable", ErrorCode.PRODUCT_NOT_FOUND);
  }

  // 1. Find the product first so we can get its image_url
  const product = await prismaClient.products.findUnique({
    where: { id: productId }
  });

  if (!product) {
      throw new NotFoundException("Product Unavailable", ErrorCode.PRODUCT_NOT_FOUND);
  }

  // 2. Refuse to delete a product that carts/orders still reference
  // (the FKs are RESTRICT; surface a clear 409 instead of a raw error).
  const [cartCount, orderCount] = await Promise.all([
    prismaClient.cart.count({ where: { productId } }),
    prismaClient.orderProduct.count({ where: { productId } }),
  ]);
  if (cartCount + orderCount > 0) {
    throw new ConflictException("Product is referenced by carts or orders and cannot be deleted", ErrorCode.CONFLICT);
  }

  // 3. Delete the product from the PostgreSQL database
  const deletedProduct = await prismaClient.products.delete({
    where: { id: productId }
  });

  // 4. Best-effort image cleanup: the row is already gone, so a Cloudinary
  // failure must not turn a successful delete into a reported failure.
  if (product.image_url) {
    const publicId = extractCloudinaryPublicId(product.image_url);
    if (publicId) {
      await cloudinary.uploader.destroy(publicId).catch((err) => {
        console.error("Failed to delete product image from Cloudinary:", err);
      });
    }
  }

  res.json({ message: "Product deleted successfully", deletedProduct });
};

export const listProducts = async(req: Request, res: Response) => {
  let whereClause: any = {};
  
  // `tags` is a comma-joined String column, so filter with contains
  // (array operators like has/hasSome would throw a Prisma validation error).
  if (req.query.tag) {
    whereClause.tags = {
      contains: String(req.query.tag),
      mode: "insensitive" as const,
    };
  }

  if (req.query.tags) {
    const tagsArray = String(req.query.tags).split(',').map((t) => t.trim()).filter(Boolean);
    if (tagsArray.length > 0) {
      // OR belongs at the top level of the where clause, not nested
      // inside the `tags` field filter.
      whereClause = {
        OR: tagsArray.map((t) => ({ tags: { contains: t, mode: "insensitive" as const } })),
      };
    }
  }
    
  const sort = req.query.sort as string;
  

  let orderByClause: any[] = [
    { createdAt: "desc" }, 
    { id: "desc" } // If timestamps are identical, sort by ID
  ]; 
    
  if (sort === "oldest") orderByClause = [{ createdAt: "asc" }, { id: "asc" }];
  if (sort === "price_asc") orderByClause = [{ price: "asc" }, { id: "desc" }];                                    
  if (sort === "price_desc") orderByClause = [{ price: "desc" }, { id: "desc" }];


  const count = await prismaClient.products.count({
    where: whereClause 
  });
  
  const { skip, take } = parsePagination(req.query, 6);

  const products = await prismaClient.products.findMany({
    skip,
    take,
    where : whereClause,
    orderBy: orderByClause
  });
  
  res.json({ count, data: products });
}

export const getProductById = async(req:Request, res:Response) =>{
    try{
        const productId = Number(req.params.id);
        const product = await prismaClient.products.findFirstOrThrow({where: {id : productId }})
        res.json(product);
    }
    catch(err:any){
        if (err?.code === "P2025") throw new NotFoundException("Product Unavailable",ErrorCode.PRODUCT_NOT_FOUND);
        throw err;
    }
}


export const searchItem = async(req: AuthenticatedRequest, res: Response) =>{
    let searchItem = req.query.q?.toString().trim().slice(0, 200);

    if (!searchItem) {
    return res.json([]);
  }

    const { skip } = parsePagination(req.query, 5);

    const retrievedProducts = await prismaClient.products.findMany({
        where: {
      OR: [
        { name: { contains: searchItem, mode: 'insensitive' } },
        { description: { contains: searchItem, mode: 'insensitive' } },
        { tags: { contains: searchItem, mode: 'insensitive' } },
      ],
    },
        skip,
        take: 5
    })
    res.json(retrievedProducts)
}

