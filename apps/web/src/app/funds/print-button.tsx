'use client';
import styles from './history.module.css';
export function PrintButton() {
  return <button type="button" className={styles.action} onClick={() => window.print()}>In hoặc lưu PDF</button>;
}
