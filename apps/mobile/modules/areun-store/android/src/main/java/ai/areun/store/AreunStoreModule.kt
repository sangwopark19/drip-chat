package ai.areun.store

import com.android.billingclient.api.*
import expo.modules.kotlin.Promise
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

private const val appId = "ai.areun.mobile"
private const val memory = "memory.30d.v1"
private val skus = setOf("crown.1000.v1", "crown.5000.v1", "crown.10000.v1", "crown.30000.v1", "crown.50000.v1", memory)

class AreunStoreModule : Module() {
  @Volatile private var active: String? = null
  private var client: BillingClient? = null
  private var account: String? = null
  private var purchasing: Promise? = null
  private var buying: String? = null

  private fun complete(state: String) {
    val caller = purchasing
    buying = null
    purchasing = null
    caller?.resolve(mapOf("state" to state))
  }

  private fun close() {
    active = null
    complete("pending")
    account = null
    client?.endConnection()
    client = null
  }

  private fun event(key: String, purchase: Purchase): Map<String, String>? {
    val product = purchase.productsList.singleOrNull() ?: return null
    val owner = purchase.accountIdentifiers?.obfuscatedAccountId ?: return null
    if (key != active || owner != account || purchase.packageName != appId ||
        product.productId !in skus || product.quantity != 1 || purchase.isSuspended) return null
    val state = when (purchase.purchaseState) {
      Purchase.PurchaseState.PURCHASED -> "purchased"
      Purchase.PurchaseState.PENDING -> "pending"
      else -> return null
    }
    // 구매 토큰은 서버 검증에만 전달한다. 단말에서 소비하거나 승인하지 않는다.
    return mapOf("session" to key, "sku" to product.productId, "binding" to owner,
      "proof" to purchase.purchaseToken, "state" to state)
  }

  private fun unavailable(promise: Promise) =
    promise.reject("ERR_STORE_UNAVAILABLE", "스토어를 확인할 수 없어요.", null)

  override fun definition() = ModuleDefinition {
    Name("AreunStore")
    Events("onStoreTransaction")

    AsyncFunction("activate") { key: String, tokens: List<String>, promise: Promise ->
      close()
      val context = appContext.reactContext?.applicationContext
      val owner = tokens.singleOrNull()
      if (context == null || context.packageName != appId || owner == null ||
          !Regex("[a-f0-9]{64}").matches(owner) || !Regex("[a-f0-9-]{36}").matches(key)) {
        unavailable(promise)
      } else {
        val billing = BillingClient.newBuilder(context)
          .enablePendingPurchases(PendingPurchasesParams.newBuilder().enableOneTimeProducts().build())
          .setListener { result, purchases ->
            if (result.responseCode == BillingClient.BillingResponseCode.OK && active == key) {
              purchases.orEmpty().mapNotNull { event(key, it) }.forEach {
                if (it["sku"] == buying) {
                  val caller = purchasing
                  purchasing = null
                  buying = null
                  caller?.resolve(it)
                } else {
                  sendEvent("onStoreTransaction", it)
                }
              }
              complete("pending")
            } else if (active == key) {
              complete(if (result.responseCode == BillingClient.BillingResponseCode.USER_CANCELED) "cancelled" else "pending")
            }
          }.build()
        active = key
        account = owner
        client = billing
        billing.startConnection(object : BillingClientStateListener {
          override fun onBillingSetupFinished(result: BillingResult) {
            if (billing === client && active == key && result.responseCode == BillingClient.BillingResponseCode.OK) {
              promise.resolve()
            } else {
              if (billing === client) close()
              unavailable(promise)
            }
          }

          override fun onBillingServiceDisconnected() {
            if (billing === client) close()
          }
        })
      }
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("products") { key: String, promise: Promise ->
      val billing = client
      if (active != key || billing == null || !billing.isReady) {
        unavailable(promise)
      } else {
        val products = skus.map { QueryProductDetailsParams.Product.newBuilder()
          .setProductId(it).setProductType(BillingClient.ProductType.INAPP).build() }
        billing.queryProductDetailsAsync(QueryProductDetailsParams.newBuilder().setProductList(products).build()) { result, details ->
          if (active != key || billing !== client || result.responseCode != BillingClient.BillingResponseCode.OK) {
            unavailable(promise)
          } else {
            val items = details.productDetailsList.mapNotNull { item ->
              val offer = item.oneTimePurchaseOfferDetailsList?.singleOrNull() ?: return@mapNotNull null
              val rental = offer.rentalDetails
              if (item.productId !in skus || offer.priceCurrencyCode != "KRW" ||
                  offer.priceAmountMicros % 1_000_000L != 0L ||
                  (item.productId == memory && (rental?.rentalPeriod != "P30D" || rental.rentalExpirationPeriod != null)) ||
                  (item.productId != memory && rental != null)) return@mapNotNull null
              mapOf("sku" to item.productId, "currency" to "KRW", "displayPrice" to offer.formattedPrice,
                "won" to (offer.priceAmountMicros / 1_000_000L).toString())
            }
            promise.resolve(items)
          }
        }
      }
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("purchase") { key: String, sku: String, binding: String, won: String, promise: Promise ->
      val billing = client
      if (active != key || billing == null || !billing.isReady || account != binding || sku !in skus || purchasing != null) {
        unavailable(promise)
      } else {
        val product = QueryProductDetailsParams.Product.newBuilder().setProductId(sku)
          .setProductType(BillingClient.ProductType.INAPP).build()
        val query = QueryProductDetailsParams.newBuilder().setProductList(listOf(product)).build()
        billing.queryProductDetailsAsync(query) { result, details ->
          val item = details.productDetailsList.singleOrNull()
          val offer = item?.oneTimePurchaseOfferDetailsList?.singleOrNull()
          val rental = offer?.rentalDetails
          val activity = appContext.currentActivity
          if (active != key || client !== billing || binding != account || purchasing != null || activity == null ||
              result.responseCode != BillingClient.BillingResponseCode.OK || item == null || item.productId != sku ||
              offer == null || offer.offerToken.isNullOrEmpty() || offer.priceCurrencyCode != "KRW" ||
              offer.priceAmountMicros % 1_000_000L != 0L || (offer.priceAmountMicros / 1_000_000L).toString() != won ||
              (sku == memory && (rental?.rentalPeriod != "P30D" || rental.rentalExpirationPeriod != null)) ||
              (sku != memory && rental != null)) {
            unavailable(promise)
          } else {
            val selected = BillingFlowParams.ProductDetailsParams.newBuilder().setProductDetails(item)
              .setOfferToken(requireNotNull(offer.offerToken)).build()
            val params = BillingFlowParams.newBuilder().setObfuscatedAccountId(binding)
              .setProductDetailsParamsList(listOf(selected)).build()
            purchasing = promise
            buying = sku
            val response = billing.launchBillingFlow(activity, params)
            if (response.responseCode != BillingClient.BillingResponseCode.OK) complete("pending")
          }
        }
      }
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("unfinished") { key: String, promise: Promise ->
      val billing = client
      if (active != key || billing == null || !billing.isReady) {
        unavailable(promise)
      } else {
        val query = QueryPurchasesParams.newBuilder().setProductType(BillingClient.ProductType.INAPP).build()
        billing.queryPurchasesAsync(query) { result, items ->
          if (active != key || billing !== client || result.responseCode != BillingClient.BillingResponseCode.OK) {
            unavailable(promise)
          } else {
            promise.resolve(items.mapNotNull { event(key, it) })
          }
        }
      }
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("deactivate") { key: String ->
      if (active == key) close()
    }.runOnQueue(Queues.MAIN)
    OnDestroy { close() }
  }
}
