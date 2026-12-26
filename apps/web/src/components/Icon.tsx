export function Icon(props: { name: string; spin?: boolean; }) {
  return <span aria-hidden="true" class={`icon fa-solid fa-${props.name}${props.spin ? ' fa-spin' : ''}`} />;
}
