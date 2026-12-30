import React from "react";
import { cn } from "@/lib/utils";

export type MiniGameButtonVariant = "main" | "ghost" | "ok" | "danger";

export type MiniGameButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
    variant?: MiniGameButtonVariant;
    size?: "lg" | "sm";
};

export function MiniGameButton({
    variant = "ghost",
    size,
    className,
    type = "button",
    ...rest
}: MiniGameButtonProps) {
    return (
        <button
            type={type}
            className={cn("da-minijeux-btn", className)}
            data-variant={variant}
            data-size={size}
            {...rest}
        />
    );
}

export type MiniGameIconButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
    tone?: "danger" | "active";
};

export function MiniGameIconButton({
    tone,
    className,
    type = "button",
    ...rest
}: MiniGameIconButtonProps) {
    return (
        <button
            type={type}
            className={cn("da-minijeux-iconbtn", className)}
            data-tone={tone}
            {...rest}
        />
    );
}

export type MiniGameChipProps = React.HTMLAttributes<HTMLSpanElement> & {
    tone?: "ok" | "acc" | "warn" | "amber";
};

export function MiniGameChip({ tone, className, ...rest }: MiniGameChipProps) {
    return <span className={cn("da-minijeux-chip", className)} data-tone={tone} {...rest} />;
}

export type MiniGamePanelProps = React.HTMLAttributes<HTMLDivElement> & {
    strong?: boolean;
};

export function MiniGamePanel({ strong, className, ...rest }: MiniGamePanelProps) {
    return (
        <div
            className={cn("da-minijeux-panel", strong && "da-minijeux-panel-strong", className)}
            {...rest}
        />
    );
}
