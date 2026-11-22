st =  int(input("Enter your first num: "))
end = int( input("Enter your last num: "))
sum=0
count =0
for i in range(st,end):
    sum += i
    count +=1

avg= sum/count
print(f"Sum of number between {st} and {end} is: {sum}")
print(f"average :{avg} ")