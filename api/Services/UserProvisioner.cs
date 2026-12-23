using BoraFrango.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace BoraFrango.Api.Services;

public sealed class UserProvisioner(BoraFrangoDbContext db)
{
    public async Task<User> UpsertAsync(
        string subject,
        string? email,
        string? name,
        string? pictureUrl,
        CancellationToken cancellationToken)
    {
        var user = await db.Users.SingleOrDefaultAsync(item => item.GoogleSubject == subject, cancellationToken);
        if (user is null)
        {
            user = new User
            {
                GoogleSubject = subject,
                Name = name ?? email ?? "Usuário",
                Email = email,
                PictureUrl = pictureUrl
            };
            db.Users.Add(user);
        }
        else
        {
            user.Name = name ?? email ?? user.Name;
            user.Email = email;
            user.PictureUrl = pictureUrl;
        }

        await db.SaveChangesAsync(cancellationToken);
        return user;
    }
}
