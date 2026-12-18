import Hero from "@/components/home/Hero";
import BrandIntro from "@/components/home/BrandIntro";
import VisualStatement from "@/components/home/VisualStatement";
import Marquee from "@/components/Marquee";
import HomePromotions from "@/components/home/HomePromotions";
import CuisineIntro from "@/components/home/CuisineIntro";
import FoodPhotography from "@/components/home/FoodPhotography";
import MenuPreview from "@/components/home/MenuPreview";
import Hospitality from "@/components/home/Hospitality";
import FamilyDining from "@/components/home/FamilyDining";
import LocationSection from "@/components/LocationSection";
import FinalCTA from "@/components/home/FinalCTA";

export default function Home() {
  return (
    <>
      <Hero />
      <BrandIntro />
      <VisualStatement />
      <Marquee />
      <HomePromotions />
      <CuisineIntro />
      <FoodPhotography />
      <MenuPreview />
      <Hospitality />
      <FamilyDining />
      <LocationSection />
      <FinalCTA />
    </>
  );
}
