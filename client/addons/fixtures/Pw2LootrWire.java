import io.netty.buffer.Unpooled;
import io.netty.buffer.ByteBufUtil;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraft.core.BlockPos;
import noobanidus.mods.lootr.network.OpenCart;
import noobanidus.mods.lootr.network.CloseCart;
import noobanidus.mods.lootr.network.UpdateModelData;
public class Pw2LootrWire {
  public static void main(String[] args) {
    emit(0,new OpenCart(Integer.MIN_VALUE)::encode);
    emit(1,new CloseCart(Integer.MAX_VALUE)::encode);
    emit(2,new UpdateModelData(new BlockPos(33554431,2047,-33554432))::encode);
    emit(2,new UpdateModelData(new BlockPos(-16, -1, -17))::encode);
  }
  private static void emit(int index, java.util.function.Consumer<FriendlyByteBuf> writer) {
    var buf=new FriendlyByteBuf(Unpooled.buffer());
    try {
      buf.m_130130_(index);
      writer.accept(buf);
      System.out.println("PW2_LOOTR_WIRE "+ByteBufUtil.hexDump(buf));
    } finally { buf.release(); }
  }
}
