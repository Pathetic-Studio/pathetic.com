export const MEME_PHONE = { id: "phone", name: "iPhone", hint: "Shoot a meme", cooldown: .32, power: 2, radius: 0, reach: 16 } as const;
export const ICED_LATTE = { id: "latte", name: "Iced latte", hint: "Throw the ice, straw and cup", cooldown: .26, power: 2, radius: 0, reach: 16 } as const;
export const ELECTRIC_STAR = { id: "star", name: "Job star", hint: "Hold to send an electric beam", cooldown: .22, power: 6.5, radius: 1.2, reach: 16 } as const;
export const WEAPONS = [
  { id: "pistol", name: "Pistol", hint: "Precise shots", cooldown: 0.24, power: 2, radius: 0, reach: 50 },
  { id: "hammer", name: "Claw hammer", hint: "Point. Swing hard.", cooldown: 0.85, power: 5, radius: 1.45, reach: 15 },
  MEME_PHONE,
  ICED_LATTE,
  { id: "bat", name: "Baseball bat", hint: "Swing", cooldown: .7, power: 5, radius: 1.2, reach: 15 },
  { id: "pizza", name: "Pizza slice", hint: "Throw the pepperoni, then the slice", cooldown: .25, power: 1.25, radius: 0, reach: 16 },
  ELECTRIC_STAR,
  { id: "plane", name: "Paper plane", hint: "Fire twin lasers", cooldown: .45, power: 5, radius: 1.05, reach: 22 },
] as const;
export type WeaponId = typeof WEAPONS[number]["id"];

// Two NDC units span the viewport. The pistol sits on the centre line,
// so the sights need more clearance than the off-centre tools.
export function getGripDropNdc(id: WeaponId | null, compact: boolean, drawerMode: boolean) {
  if (id === "pistol") return compact ? .48 : .42;
  return drawerMode ? .32 : .14;
}
