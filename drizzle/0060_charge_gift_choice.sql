ALTER TABLE "orders" ADD COLUMN "charge_gift" text;--> statement-breakpoint
-- 배포 중이나 코드를 되돌렸을 때, 선택을 모르는 이전 코드가 '아껴두기'로 만든 주문을 확정해도 쿠폰을 쓰지 않게 한다.
-- 이전 코드는 갱신된 행이 없으면 상품 보너스를 지급한다. charge_gift가 비어 있는 주문은 이전 방식 그대로 둔다.
CREATE FUNCTION coupon_follows_order_choice() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF OLD.used_at IS NULL AND NEW.used_at IS NOT NULL AND EXISTS (
    SELECT FROM public.orders
    WHERE id = NEW.order_id AND charge_gift IS NOT NULL AND charge_gift <> NEW.code
  ) THEN
    RETURN NULL;
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER coupon_order_choice BEFORE UPDATE OF used_at ON "coupon_redemptions"
FOR EACH ROW EXECUTE FUNCTION coupon_follows_order_choice();
