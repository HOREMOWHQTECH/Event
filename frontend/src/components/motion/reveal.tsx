"use client";

import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ElementType,
  type ReactNode,
} from "react";

export type RevealVariant =
  | "up"
  | "fade"
  | "left"
  | "right"
  | "scale"
  | "clip";

type RevealProps = {
  children: ReactNode;
  as?: ElementType;
  className?: string;
  /** Entrance variant. "clip" is the signature wipe reveal. */
  variant?: RevealVariant;
  /** Extra delay in milliseconds on top of the scroll trigger. */
  delay?: number;
  /** Play as soon as mounted (for above-the-fold content). */
  immediate?: boolean;
  style?: CSSProperties;
};

/**
 * Scroll-triggered entrance wrapper. Hidden styles only apply under
 * `html.js` (set by an inline script before paint), so content stays
 * visible for no-JS visitors and until hydration completes.
 */
export function Reveal({
  children,
  as,
  className = "",
  variant = "up",
  delay = 0,
  immediate = false,
  style,
}: RevealProps) {
  const ref = useRef<HTMLElement | null>(null);
  const [visible, setVisible] = useState(false);
  const Tag = (as ?? "div") as ElementType;

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (immediate || !("IntersectionObserver" in window)) {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        observer.disconnect();
        setVisible(true);
      },
      { threshold: 0, rootMargin: "0px 0px -4% 0px" }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [immediate]);

  return (
    <Tag
      ref={ref}
      className={`mv mv--${variant}${visible ? " is-in" : ""} ${className}`.trim()}
      style={{ ...style, transitionDelay: `${delay}ms` }}
    >
      {children}
    </Tag>
  );
}

type RevealGroupProps = {
  children: ReactNode;
  as?: ElementType;
  className?: string;
  variant?: RevealVariant;
  /** Delay between each child's entrance, in milliseconds. */
  stagger?: number;
  /** Base delay before the first child animates. */
  delay?: number;
};

/**
 * Reveals a container's direct element children with a symmetric stagger.
 * Use for card grids and lists where each item should cascade in.
 */
export function RevealGroup({
  children,
  as,
  className = "",
  variant = "up",
  stagger = 80,
  delay = 0,
}: RevealGroupProps) {
  const ref = useRef<HTMLElement | null>(null);
  const [visible, setVisible] = useState(false);
  const Tag = (as ?? "div") as ElementType;

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const items = Array.from(el.children) as HTMLElement[];
    items.forEach((item, index) => {
      item.style.transitionDelay = `${delay + index * stagger}ms`;
    });

    if (!("IntersectionObserver" in window)) {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        observer.disconnect();
        setVisible(true);
      },
      { threshold: 0, rootMargin: "0px 0px -2% 0px" }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [delay, stagger]);

  return (
    <Tag
      ref={ref}
      className={`mv-group mv-group--${variant}${visible ? " is-in" : ""} ${className}`.trim()}
    >
      {children}
    </Tag>
  );
}
