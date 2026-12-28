export default function PropertyImage({
  src,
  alt = "Property image",
  className = "",
  style = {},
}) {
  return (
    <img
      src={src}
      alt={alt}
      className={className}
      style={style}
      loading="lazy"
      decoding="async"
    />
  );
}
