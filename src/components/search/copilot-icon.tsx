import { FileText } from "lucide-react";
import { isInternalHref } from "@/components/search/copilot-format";

interface CopilotIconProps {
    src?: string;
    className?: string;
}

/** Icône Dofus (asset interne) avec repli Lucide si absente ou non locale. */
export function CopilotIcon({ src, className = "h-4 w-4" }: CopilotIconProps) {
    if (!src || !isInternalHref(src)) {
        return <FileText className={className} aria-hidden="true" />;
    }
    return (
        // eslint-disable-next-line @next/next/no-img-element
        <img
            src={src}
            alt=""
            aria-hidden="true"
            className={`${className} shrink-0 object-contain`}
            loading="lazy"
        />
    );
}
