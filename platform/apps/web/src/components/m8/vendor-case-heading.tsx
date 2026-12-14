'use client';

import { useEffect, useRef } from 'react';

export function VendorCaseHeading({ title }: { title: string }) {
    const heading = useRef<HTMLHeadingElement>(null);
    useEffect(() => { heading.current?.focus(); }, [title]);
    return <h2 id="vendor-case-heading" className="b" tabIndex={-1} ref={heading}>{title}</h2>;
}
