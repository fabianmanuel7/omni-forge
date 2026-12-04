package omniforge.fixture;
import com.blamejared.crafttweaker.impl.script.ScriptRecipe;
import com.blamejared.crafttweaker.impl.script.ScriptSerializer;
import io.netty.buffer.ByteBufUtil;
import io.netty.buffer.Unpooled;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraft.resources.ResourceLocation;
/** Encodes inert fixture text; it never loads or executes a script. */
public final class ScriptRecipeFixture {
    public static void main(String[] args) {
        var data = new FriendlyByteBuf(Unpooled.buffer());
        try {
            var recipe = new ScriptRecipe(new ResourceLocation("crafttweaker", "fixture"), "fixture.zs", "// fixture hú\n");
            ScriptSerializer.INSTANCE.toNetwork(data, recipe);
            System.out.println(ByteBufUtil.hexDump(data));
        } finally { data.release(); }
    }
}
