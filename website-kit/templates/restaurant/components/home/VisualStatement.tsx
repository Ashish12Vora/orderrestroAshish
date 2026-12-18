import Image from "next/image";

export default function VisualStatement() {
  return (
    <section className="relative h-[62vh] min-h-[420px] overflow-hidden bg-near-black">
      <Image
        src="/images/interior-curries.webp"
        alt="Warm restaurant interior at SAFFRON TABLE with copper kadai curries on the table"
        fill
        sizes="100vw"
        className="object-cover object-center"
      />
      <div className="absolute inset-0 bg-black/45" />
      <div className="container-editorial relative flex h-full flex-col items-end justify-center text-right">
        <h2 className="font-display text-[44px] leading-[1.05] text-ivory sm:text-[64px] lg:text-[84px]">
          DINE.
          <br />
          RELAX.
          <br />
          ENJOY.
        </h2>
      </div>
    </section>
  );
}
