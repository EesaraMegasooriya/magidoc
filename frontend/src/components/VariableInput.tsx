import { useLayoutEffect, useMemo, useRef, useState, type InputHTMLAttributes, type KeyboardEvent } from 'react';
import { cn } from '../lib/cn';
import { completeVariable, tokenize, type VarMap, type VarStatus } from '../lib/variables';

export const VAR_STATUS_CLASS: Record<VarStatus, string> = {
  resolved: 'bg-success-soft text-success',
  empty: 'bg-warning-soft text-warning',
  unresolved: 'bg-danger-soft text-danger',
};

/** Sets an input's value the way typing does, so React's onChange runs. */
function typeInto(el: HTMLInputElement, text: string, caret: number) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  setter?.call(el, text);
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.setSelectionRange(caret, caret);
  requestAnimationFrame(() => el.setSelectionRange(caret, caret)); // after React re-renders the controlled value
}

/**
 * A text input that colours {{variables}} by status (defined / empty / undefined) and completes them with Tab.
 *
 * A click-through mirror layer on top of the (transparent-text) input renders the coloured tokens — on top so it
 * also works for inputs with an opaque background — while the native input keeps caret, selection, IME and
 * accessibility. The element structure never changes while typing (so focus is never lost); when there are no
 * variables the input simply shows its own text.
 *
 * Tab completion: typing "{{acc" shows the rest of the best match faintly ("essToken}}"); Tab accepts it. In an empty
 * field whose placeholder is a variable (e.g. "{{accessToken}}"), Tab fills it in. With nothing to complete, Tab
 * moves focus as usual.
 *
 * `textClassName` holds the classes that place text inside the input (horizontal padding, font family/size);
 * they are applied to both layers. `mirrorClassName` offsets the mirror for bordered inputs (e.g. "inset-px").
 */
export function VariableInput({
  scope,
  className,
  textClassName,
  wrapperClassName,
  mirrorClassName,
  value,
  ...rest
}: Omit<InputHTMLAttributes<HTMLInputElement>, 'value'> & {
  value: string;
  scope: VarMap | undefined;
  textClassName: string;
  wrapperClassName?: string;
  mirrorClassName?: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  const mirror = useRef<HTMLSpanElement>(null);
  const [focused, setFocused] = useState(false);
  const [caret, setCaret] = useState<number | null>(null);
  const tokens = useMemo(() => (scope && value.includes('{{') ? tokenize(value, scope) : null), [value, scope]);
  const highlighted = !!tokens?.some((t) => t.kind === 'var');
  const editable = !rest.readOnly && !rest.disabled;
  const placeholder = typeof rest.placeholder === 'string' ? rest.placeholder : undefined;

  const completion = useMemo(
    () => (editable && focused && caret !== null ? completeVariable(value, caret, scope, placeholder) : null),
    [editable, focused, caret, value, scope, placeholder],
  );
  // The faint suggestion is only drawn when the caret is at the end (where it can be placed exactly).
  const ghost = completion && caret === value.length ? completion.ghost : '';

  const sync = () => {
    const el = input.current;
    if (!el) return;
    if (mirror.current) mirror.current.style.transform = `translateX(${-el.scrollLeft}px)`;
    const pos = el.selectionStart === el.selectionEnd ? el.selectionStart : null; // no suggestions over a selection
    setCaret((c) => (c === pos ? c : pos));
  };
  useLayoutEffect(sync);

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Tab' && !e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey && completion && input.current) {
      e.preventDefault();
      typeInto(input.current, completion.text, completion.caret);
      return;
    }
    rest.onKeyDown?.(e);
  };

  return (
    <span className={cn('relative flex min-w-0', wrapperClassName)}>
      <span
        aria-hidden="true"
        data-var-mirror
        className={cn('pointer-events-none absolute inset-0 z-10 flex items-center overflow-hidden whitespace-pre', textClassName, mirrorClassName)}
      >
        <span ref={mirror} className="text-fg">
          {highlighted
            ? tokens!.map((t, i) =>
                t.kind === 'text' ? (
                  <span key={i}>{t.text}</span>
                ) : (
                  <span key={i} data-var={t.info.name} data-var-status={t.info.status} className={cn('rounded-[3px]', VAR_STATUS_CLASS[t.info.status])}>
                    {t.text}
                  </span>
                ),
              )
            : ghost && <span className="invisible">{value}</span>}
          {ghost && (
            <span className="text-faint" data-var-ghost>
              {ghost}
            </span>
          )}
        </span>
      </span>
      <input
        {...rest}
        ref={input}
        value={value}
        onKeyDown={onKeyDown}
        onFocus={(e) => {
          setFocused(true);
          rest.onFocus?.(e);
        }}
        onBlur={(e) => {
          setFocused(false);
          rest.onBlur?.(e);
        }}
        onScroll={(e) => {
          sync();
          rest.onScroll?.(e);
        }}
        onSelect={(e) => {
          sync();
          rest.onSelect?.(e);
        }}
        onKeyUp={(e) => {
          sync();
          rest.onKeyUp?.(e);
        }}
        className={cn('relative w-full min-w-0', className, textClassName, highlighted && 'text-transparent caret-fg selection:bg-accent/25')}
      />
      {completion && (
        <span
          className="pointer-events-none absolute right-1.5 top-1/2 z-20 -translate-y-1/2 rounded border border-line bg-panel px-1 font-sans text-[10px] font-medium text-faint"
          data-var-tab-hint
          title={`Tab inserts {{${completion.name}}}`}
        >
          Tab
        </span>
      )}
    </span>
  );
}
