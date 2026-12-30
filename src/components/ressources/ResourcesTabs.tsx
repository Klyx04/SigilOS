"use client";

import { useState } from "react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Flame, BookOpen, Library, Tv, Link2, BookMarked } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";

interface ResourcesTabsProps {
    initialTab: string;
    guildId: string;
    isSuperAdmin: boolean;
    almanaxSection: React.ReactNode;
    newsSection: React.ReactNode;
    encyclopediaSection: React.ReactNode;
    creatorsSection: React.ReactNode;
    linksSection: React.ReactNode;
    guidesSection: React.ReactNode;
}

export function ResourcesTabs({
    initialTab,
    guildId,
    almanaxSection,
    newsSection,
    encyclopediaSection,
    creatorsSection,
    linksSection,
    guidesSection,
}: ResourcesTabsProps) {
    const router = useRouter();
    const searchParams = useSearchParams();
    const [activeTab, setActiveTab] = useState(initialTab);

    const handleTabChange = (value: string) => {
        setActiveTab(value);
        const params = new URLSearchParams(searchParams.toString());
        params.set("tab", value);
        router.push(`?${params.toString()}`, { scroll: false });
    };

    const TABS = [
        { value: "almanax", label: "Almanax", icon: Flame, tourKey: "ressources-almanax-tab" },
        { value: "news", label: "Actualités", icon: BookOpen, tourKey: null },
        { value: "encyclopedia", label: "Encyclopédie", icon: Library, tourKey: null },
        { value: "creators", label: "Créateurs", icon: Tv, tourKey: null },
        { value: "links", label: "Liens & Outils", icon: Link2, tourKey: "ressources-links-tab" },
        { value: "guides", label: "Guides", icon: BookMarked, tourKey: null },
    ];

    return (
        <Tabs value={activeTab} onValueChange={handleTabChange} className="w-full">
            <div className="da-ressources-tabs-wrap mb-6 max-w-full" data-tour="ressources-tabs">
                <TabsList className="da-ressources-tabs h-auto w-max max-w-none flex-nowrap">
                    {TABS.map((t) => (
                        <TabsTrigger
                            key={t.value}
                            value={t.value}
                            {...(t.tourKey ? { "data-tour": t.tourKey } : {})}
                            className="da-ressources-tab"
                        >
                            <t.icon className="h-4 w-4" aria-hidden="true" />
                            <span>{t.label}</span>
                        </TabsTrigger>
                    ))}
                </TabsList>
            </div>

            <TabsContent value="almanax" className="mt-4 border-none p-0 outline-none">
                {almanaxSection}
            </TabsContent>
            <TabsContent value="news" className="mt-4 border-none p-0 outline-none">
                {newsSection}
            </TabsContent>
            <TabsContent value="encyclopedia" className="mt-4 border-none p-0 outline-none">
                {encyclopediaSection}
            </TabsContent>
            <TabsContent value="creators" className="mt-4 border-none p-0 outline-none">
                {creatorsSection}
            </TabsContent>
            <TabsContent value="links" className="mt-4 border-none p-0 outline-none">
                {linksSection}
            </TabsContent>
            <TabsContent value="guides" className="mt-4 border-none p-0 outline-none">
                {guidesSection}
            </TabsContent>
        </Tabs>
    );
}
