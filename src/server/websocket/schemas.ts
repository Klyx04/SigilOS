import { z } from "zod";

export const GarticDrawSchema = z.object({
    dataUrl: z.string().max(1024 * 1024), // 1MB limit check (redundant but good)
});

export const GarticTextSchema = z.object({
    text: z.string().min(1).max(100),
});

export const SkribblDrawSchema = z.union([
    z.object({
        type: z.string().optional(),
        x0: z.number().optional(),
        y0: z.number().optional(),
        x1: z.number().optional(),
        y1: z.number().optional(),
        normX: z.number().optional(),
        normY: z.number().optional(),
        color: z.string().optional(),
        lineWidth: z.number().optional(),
        pathId: z.string().optional(),
    }),
    z.array(z.object({
        type: z.string().optional(),
        x0: z.number().optional(),
        y0: z.number().optional(),
        x1: z.number().optional(),
        y1: z.number().optional(),
        normX: z.number().optional(),
        normY: z.number().optional(),
        color: z.string().optional(),
        lineWidth: z.number().optional(),
        pathId: z.string().optional(),
    }))
]);

export const SkribblGuessSchema = z.object({
    text: z.string().min(1).max(100),
});

export const GeoguesserGuessSchema = z.object({
    x: z.number().finite().min(-1000).max(1000),
    y: z.number().finite().min(-1000).max(1000),
    worldId: z.number().int().min(-10).max(1000).optional(),
    mapId: z.number().int().min(1).max(2_000_000_000).optional(),
});
