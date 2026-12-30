import { getSystemAnnouncement } from "@/server/actions/announcement-actions";
import { DA_DASHBOARD_SCOPE } from "@/lib/da-scope";
import { Info, AlertTriangle, Wrench } from "lucide-react";

const typeConfig = {
    info: { icon: Info, label: "Information" },
    warning: { icon: AlertTriangle, label: "Avertissement" },
    maintenance: { icon: Wrench, label: "Maintenance" },
};

export async function AnnouncementBanner() {
    const announcement = await getSystemAnnouncement();
    if (!announcement) return null;

    const config = typeConfig[announcement.type] || typeConfig.info;
    const Icon = config.icon;
    const tone = announcement.type in typeConfig ? announcement.type : "info";

    return (
        <div
            {...DA_DASHBOARD_SCOPE}
            data-tone={tone}
            className="da-portal da-announcement-banner"
            role="status"
            aria-label={config.label}
        >
            <Icon className="da-announcement-icon h-4 w-4 shrink-0" aria-hidden="true" />
            <p className="min-w-0 flex-1 text-sm font-medium">{announcement.message}</p>
            {announcement.expiresAt && (
                <span className="da-announcement-expiry">
                    {new Date(announcement.expiresAt).toLocaleTimeString("fr-FR", {
                        hour: "2-digit",
                        minute: "2-digit",
                    })}
                </span>
            )}
        </div>
    );
}
