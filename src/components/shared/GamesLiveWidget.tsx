"use client";

import React, { useState, useEffect, useCallback } from "react";
import { io } from "socket.io-client";
import { buildWsUrl } from "@/lib/socket-utils";
import { Eye, X, Play, Activity, Gamepad2 } from "lucide-react";
import { useParams, useRouter } from "next/navigation";
import { motion, AnimatePresence } from "framer-motion";
import { useReducedMotion } from "@/lib/use-reduced-motion";

interface LiveRoom {
    id?: string;
    roomId?: string;
    hostName?: string;
    playerCount: number;
    maxPlayers: number;
    gameType: 'guesser' | 'bomb';
}

interface GamesLiveWidgetProps {
    isOpen: boolean;
    onOpenChange: (open: boolean) => void;
    onRoomCountChange?: (count: number) => void;
    guildId?: string;
}

export function GamesLiveWidget({ isOpen, onOpenChange, onRoomCountChange, guildId: propGuildId }: GamesLiveWidgetProps) {
    const params = useParams();
    const guildId = propGuildId || params.guildId as string;
    const router = useRouter();
    const [rooms, setRooms] = useState<LiveRoom[]>([]);
    const reducedMotion = useReducedMotion();

    const getWsUrl = useCallback((): string => {
        return buildWsUrl();
    }, []);

    useEffect(() => {
        if (!guildId) return;

        const s = io(getWsUrl(), {
            path: "/socket.io/",
            withCredentials: true,
            transports: ["websocket", "polling"],
            reconnectionAttempts: 5,
            query: { guildId }
        });

        const refreshRooms = () => {
            s.emit("geoguesser:room:list");
            s.emit("bomb:room:list");
        };

        s.on("connect", refreshRooms);

        const handleRoomUpdate = (type: LiveRoom['gameType']) => (data: any[]) => {
            setRooms(prev => {
                const other = prev.filter(r => r.gameType !== type);
                const next = (data || []).map(r => ({
                    ...r,
                    maxPlayers: r.maxPlayers ?? 8,
                    gameType: type,
                }));
                const updated = [...other, ...next];
                return updated;
            });
        };

        s.on("geoguesser:room:list", handleRoomUpdate('guesser'));
        s.on("bomb:room:list", handleRoomUpdate('bomb'));

        const timer = setInterval(refreshRooms, 5000);

        return () => {
            s.disconnect();
            clearInterval(timer);
        };
    }, [guildId, getWsUrl]);

    useEffect(() => {
        onRoomCountChange?.(rooms.length);
    }, [rooms.length, onRoomCountChange]);

    const handleSpectate = (room: LiveRoom) => {
        const rid = room.id || room.roomId;
        if (!rid) return;

        onOpenChange(false);

        if (room.gameType === 'bomb') {
            router.push(`/dashboard/${guildId}/mini-jeux/sigil-bomb?room=${encodeURIComponent(rid)}&spectate=true`);
            return;
        }
        router.push(`/dashboard/${guildId}/mini-jeux?spectateRoom=${encodeURIComponent(rid)}`);
    };

    return (
        <AnimatePresence>
            {isOpen && (
                <div
                    data-da="wakfu"
                    data-block="emeraude"
                    data-quality={reducedMotion ? "low" : "high"}
                    className="da-portal da-minijeux-live fixed top-[76px] right-4 sm:right-24 z-[100]"
                >
                    <motion.div
                        initial={reducedMotion ? false : { opacity: 0, scale: 0.96, y: -8 }}
                        animate={{ opacity: 1, scale: 1, y: 0 }}
                        exit={reducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.96, y: -8 }}
                        transition={{ duration: reducedMotion ? 0 : 0.18, ease: "easeOut" }}
                        className="da-minijeux-live-panel"
                    >
                        {/* Header */}
                        <div className="da-minijeux-live-head">
                            <div className="da-minijeux-live-head-title">
                                <span className="da-minijeux-live-dot" aria-hidden="true">
                                    <Activity className="w-3.5 h-3.5" />
                                </span>
                                <h3 className="da-minijeux-title text-[11px]">Parties en cours</h3>
                            </div>
                            <button
                                type="button"
                                onClick={() => onOpenChange(false)}
                                aria-label="Fermer les parties en cours"
                                className="da-minijeux-iconbtn"
                            >
                                <X size={16} aria-hidden="true" />
                            </button>
                        </div>

                        {/* List */}
                        <div className="da-minijeux-live-list da-minijeux-scroll">
                            {rooms.length === 0 ? (
                                <div className="da-minijeux-live-empty">
                                    <Gamepad2 size={30} strokeWidth={1.2} aria-hidden="true" />
                                    <span className="da-minijeux-kicker text-center">
                                        Aucune partie trouvée...
                                    </span>
                                </div>
                            ) : (
                                rooms.map((room, idx) => (
                                    <div
                                        key={`${room.gameType}-${room.id || room.roomId || idx}`}
                                        className="da-minijeux-live-room"
                                    >
                                        <div className="flex min-w-0 flex-col gap-1 pr-2">
                                            <div className="flex items-center gap-1.5">
                                                <span
                                                    className="da-minijeux-chip"
                                                    data-tone={room.gameType === 'bomb' ? 'warn' : 'ok'}
                                                >
                                                    {room.gameType === 'bomb' ? 'Bomb' : 'Guesser'}
                                                </span>
                                                <span className="da-minijeux-kicker">
                                                    {room.playerCount}/{room.maxPlayers}
                                                </span>
                                            </div>
                                            <span className="da-minijeux-title truncate text-[11px]">
                                                {room.hostName || (room.id || room.roomId || "").slice(0, 8)}
                                            </span>
                                        </div>

                                        <button
                                            type="button"
                                            onClick={() => handleSpectate(room)}
                                            className="da-minijeux-btn"
                                            data-size="sm"
                                        >
                                            <Eye size={11} aria-hidden="true" />
                                            Live
                                        </button>
                                    </div>
                                ))
                            )}
                        </div>

                        {/* Footer Link */}
                        <button
                            type="button"
                            onClick={() => { router.push(`/dashboard/${guildId}/mini-jeux`); onOpenChange(false); }}
                            className="da-minijeux-live-foot"
                        >
                            Arcade
                            <Play size={9} aria-hidden="true" />
                        </button>
                    </motion.div>
                </div>
            )}
        </AnimatePresence>
    );
}
