import { cn } from '@/lib/utils';

interface ITitleFieldProps {
  name: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  readOnly?: boolean;
  isPreview?: boolean;
}

const TEXT = 'wrap-break-word whitespace-pre-wrap';

/**
 * A title edited in place, inside its own heading. It wraps where the heading does, so opening the
 * editor moves nothing below it. The hidden copy of the text is what gives the field its height.
 */
export default function TitleField({
  name,
  label,
  value,
  onChange,
  readOnly,
  isPreview,
}: ITitleFieldProps) {
  return (
    <span className="relative block">
      <span aria-hidden="true" className={cn('invisible block', TEXT)}>
        {value || label}
      </span>
      <textarea
        name={name}
        aria-label={label}
        value={value}
        readOnly={readOnly}
        rows={1}
        enterKeyHint="done"
        placeholder={label}
        onChange={event => onChange(event.target.value.replace(/\s*\n\s*/g, ' '))}
        onClick={event => event.stopPropagation()}
        onKeyDown={event => {
          // Safari reports the Enter that confirms an IME candidate as keyCode 229, composition over.
          if (event.key !== 'Enter' || event.nativeEvent.isComposing || event.keyCode === 229)
            return;
          event.preventDefault();
          event.currentTarget.blur();
        }}
        className={cn(
          'placeholder:text-muted-foreground absolute inset-x-0 top-0 h-[calc(100%+4px)] w-full resize-none overflow-hidden bg-transparent font-[inherit] leading-[inherit] tracking-[inherit] text-[inherit] outline-none select-text',
          TEXT,
          isPreview && 'cursor-default',
        )}
      />
    </span>
  );
}
