'use client';

import { useFormStatus } from 'react-dom';
import type { ComponentProps } from 'react';

/** 요청을 보내는 동안 단추를 막아, 한 번 누른 것이 두 번 전송되지 않게 한다. */
export default function SubmitButton(props: ComponentProps<'button'>) {
  const { pending } = useFormStatus();
  return <button type="submit" {...props} disabled={pending || props.disabled} aria-busy={pending} />;
}
