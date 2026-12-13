'use client';

import { useEffect, useRef } from 'react';

export function TradeEvidenceHeading({ id, children }: { id: string; children: string }) {
    const heading = useRef<HTMLHeadingElement>(null);
    useEffect(() => { heading.current?.focus(); }, [id]);
    return <h2 className="b" id={id} ref={heading} tabIndex={-1}>{children}</h2>;
}
