/**
 * ListStates: what a Catalogue list shows when it has no rows to draw: grey shapes while loading, the error with "Try
 * again", or a friendly empty message. With rows it draws them, and an error above them when a refresh failed.
 * Module: pages/admin/catalogue. Props: rows (null while loading), error, onRetry, empty, shape ("row" or "card"), children.
 */
import type { ComponentProps, ReactNode } from "react";
import { EmptyState, ErrorState } from "../../../components/admin/States";
import styles from "./catalogue.module.css";

interface Props { rows: readonly unknown[] | null; error: string | null; onRetry: () => void; empty: ComponentProps<typeof EmptyState>; shape?: "row" | "card"; children: ReactNode }

export default function ListStates({ rows, error, onRetry, empty, shape = "row", children }: Props) {
  if (rows?.length) return <>{error && <ErrorState message={error} onRetry={onRetry} />}{children}</>;
  if (error) return <ErrorState message={error} onRetry={onRetry} />;
  if (rows) return <EmptyState {...empty} />;
  return <div className={shape === "card" ? styles.loadingCards : styles.loadingRows} role="status" aria-label="Loading">{Array.from({ length: 6 }, (_, index) => <span key={index} />)}</div>;
}
