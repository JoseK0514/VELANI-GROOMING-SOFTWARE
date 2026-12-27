"use client";

import { useEffect, useId, useRef, useState } from "react";
import { pinLength } from "@/core/accountModel";
import { shortestPassword } from "@/core/signInModel";
import { t } from "@/core/words";
import { CheckedIcon, NotCheckedIcon } from "./icons";
import { Field, useDescribedBy } from "./parts";

/** The fields for what only the person knows: a password, an emailed code and a PIN. */

/** A password, with a way to look at it. Browsers fill it in and offer to keep it by the name of the field. */
export function PasswordField({
  label,
  value,
  onChange,
  isNew = false,
  focus = false,
  refocus = 0,
  isWrong = false,
}: {
  label: string;
  value: string;
  onChange: (text: string) => void;
  /** The person is choosing it, so the browser may suggest one. */
  isNew?: boolean;
  focus?: boolean;
  refocus?: number;
  isWrong?: boolean;
}) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [isShown, setShown] = useState(false);
  const describedBy = useDescribedBy(isNew ? `${id}-note` : undefined, isWrong);
  useEffect(() => {
    if (focus || refocus > 0) input.current?.focus();
  }, [focus, refocus]);
  return (
    <div className="field">
      <label className="field-label" htmlFor={id}>
        {label}
      </label>
      <div className="password">
        <input
          ref={input}
          id={id}
          name={isNew ? "new-password" : "password"}
          type={isShown ? "text" : "password"}
          autoComplete={isNew ? "new-password" : "current-password"}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          minLength={isNew ? shortestPassword : undefined}
          maxLength={128}
          value={value}
          aria-describedby={describedBy}
          aria-invalid={isWrong || undefined}
          onChange={(event) => onChange(event.target.value)}
        />
        <button type="button" className="link show" aria-label={isShown ? t("Hide password") : t("Show password")} onClick={() => setShown(!isShown)}>
          {isShown ? t("Hide") : t("Show")}
        </button>
      </div>
      {isNew ? (
        <p className="field-note" id={`${id}-note`}>
          {t("At least 10 characters. Several words work well.")}
        </p>
      ) : null}
    </div>
  );
}

/** The eight digits from an email. */
export function CodeField({ value, onChange, focus = false, refocus = 0, isWrong = false }: { value: string; onChange: (text: string) => void; focus?: boolean; refocus?: number; isWrong?: boolean }) {
  return (
    <Field label={t("Code")} placeholder={t("8 digits")} value={value} onChange={onChange} inputMode="numeric" autoComplete="one-time-code" spaced focus={focus} refocus={refocus} isWrong={isWrong} />
  );
}

/** Four digits as four marks. The keyboard on the desk and the one on a phone both write in it. */
export function PinField({
  label,
  value,
  onChange,
  focus = false,
  refocus = 0,
  isHidden = false,
  isWrong = false,
  disabled = false,
}: {
  label: string;
  value: string;
  onChange: (text: string) => void;
  focus?: boolean;
  refocus?: number;
  /** Hidden from whoever stands beside the desk. A PIN that is being made is shown. */
  isHidden?: boolean;
  isWrong?: boolean;
  disabled?: boolean;
}) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const describedBy = useDescribedBy(undefined, isWrong);
  useEffect(() => {
    if ((focus || refocus > 0) && !disabled) input.current?.focus();
  }, [focus, refocus, disabled]);
  return (
    <div className="field">
      <label className="field-label" htmlFor={id}>
        {label}
      </label>
      <div className="pin">
        <input
          ref={input}
          id={id}
          inputMode="numeric"
          autoComplete="off"
          // A PIN belongs to one salon and one device. A browser that kept it would give it to whoever is next.
          data-1p-ignore
          data-lpignore="true"
          spellCheck={false}
          disabled={disabled}
          aria-describedby={describedBy}
          aria-invalid={isWrong || undefined}
          className={isHidden ? "hides" : undefined}
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
        <span className="pin-marks" aria-hidden="true">
          {Array.from({ length: pinLength }, (_, index) => (
            <span key={index} className={index < value.length ? "full" : undefined}>
              {isHidden ? "" : (value[index] ?? "")}
            </span>
          ))}
        </span>
      </div>
    </div>
  );
}

/** One quiet choice in a line, for what most people never change. */
export function QuietCheck({ title, checked, onToggle }: { title: string; checked: boolean; onToggle: () => void }) {
  return (
    <button type="button" role="checkbox" className="quiet-check" aria-checked={checked} onClick={onToggle}>
      {checked ? <CheckedIcon /> : <NotCheckedIcon />}
      <span>{title}</span>
    </button>
  );
}

/** The account a password belongs to, for the browser's own list of passwords. Nobody needs to see it. */
export const HiddenEmail = ({ email }: { email: string }) => <input className="hidden-words" type="email" name="email" autoComplete="username" value={email} readOnly tabIndex={-1} aria-hidden="true" />;
