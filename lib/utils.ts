import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

/**
 * Abre una URL en una pestaña nueva con un enlace, no con `window.open`.
 *
 * En la PC de la oficina algo (una extensión del navegador) reemplaza
 * `window.open` en el sitio publicado y el botón de Drive tiraba
 * "window.open is not a function". Un `<a target="_blank">` no depende de eso.
 */
export function openInNewTab(url: string): void {
  const link = document.createElement('a')
  link.href = url
  link.target = '_blank'
  link.rel = 'noopener noreferrer'
  document.body.appendChild(link)
  link.click()
  link.remove()
}
