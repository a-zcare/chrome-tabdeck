const paths = {
  add: 'M12 5v14M5 12h14',
  close: 'm6 6 12 12M18 6 6 18',
  chevron: 'm9 6 6 6-6 6',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  settings: 'M10 3h4l.5 2.4 1.8 1 2.4-.7 2 3.5-1.8 1.7v2l1.8 1.7-2 3.5-2.4-.7-1.8 1L14 21h-4l-.5-2.6-1.8-1-2.4.7-2-3.5L5.1 13v-2L3.3 9.3l2-3.5 2.4.7 1.8-1L10 3ZM15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
} as const

export function ControlIcon({ name }: { name: keyof typeof paths }) {
  return <svg className={`control-icon icon-${name}`} viewBox="0 0 24 24" aria-hidden="true"
    fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <path d={paths[name]} />
  </svg>
}
